import { timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import { getPrivateObject } from "../storage/s3";
import {
  claimNextLookupRequest,
  claimNextOutboxItem,
  completeLookupRequest,
  completeOutboxItem,
  deadLetterOutboxItem,
  deleteAttachmentLink,
  failLookupRequest,
  getOutboxAttachmentAsset,
  getOutboxItemContext,
  getSyncCredential,
  recordAttachmentLink,
  recordCredentialValidation,
  recordIssueLink,
  retryOutboxItem,
} from "./sync-service";

/**
 * Internal API consumed by the Jira sync worker. The worker no longer talks to
 * PostgreSQL directly; it reaches the outbox + credentials through these
 * endpoints, authenticated with a shared service token (see solution §5/§10).
 *
 * These routes are mounted BEFORE the user-session auth middleware and use
 * their own service-token guard instead.
 */

function safeEqual(provided: string, expected: string): boolean {
  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);
  if (providedBuffer.length !== expectedBuffer.length) {
    return false;
  }
  return timingSafeEqual(providedBuffer, expectedBuffer);
}

function extractToken(authorization: string | undefined): string | null {
  if (!authorization) {
    return null;
  }
  const bearer = authorization.match(/^Bearer\s+(\S+)$/i);
  return bearer?.[1] ?? null;
}

const jiraSync = new Hono();

jiraSync.use("*", async (c, next) => {
  const expected = process.env.JIRA_WORKER_SERVICE_TOKEN?.trim();
  if (!expected) {
    throw new HTTPException(503, {
      message: "JIRA_WORKER_SERVICE_TOKEN is not configured",
    });
  }

  const provided =
    extractToken(c.req.header("Authorization")) ??
    c.req.header("x-jira-worker-token") ??
    null;

  if (!provided || !safeEqual(provided, expected)) {
    throw new HTTPException(401, { message: "Invalid worker service token" });
  }

  await next();
});

const claimBodySchema = v.object({
  workerId: v.pipe(v.string(), v.minLength(1)),
});
const errorBodySchema = v.object({
  error: v.pipe(v.string(), v.minLength(1)),
  retryDelayMs: v.optional(v.pipe(v.number(), v.minValue(0))),
});
const validationResultSchema = v.object({
  isValid: v.boolean(),
  jiraAccountId: v.optional(v.nullable(v.string())),
  displayName: v.optional(v.nullable(v.string())),
  lastError: v.optional(v.nullable(v.string())),
});
const issueLinkSchema = v.object({
  externalId: v.pipe(v.string(), v.minLength(1)),
  url: v.pipe(v.string(), v.minLength(1)),
  title: v.optional(v.nullable(v.string())),
});
const attachmentLinkSchema = v.object({
  jiraAttachmentId: v.pipe(v.string(), v.minLength(1)),
  url: v.pipe(v.string(), v.minLength(1)),
  filename: v.pipe(v.string(), v.minLength(1)),
});
const lookupResultSchema = v.object({
  result: v.any(),
});
const lookupErrorSchema = v.object({
  error: v.pipe(v.string(), v.minLength(1)),
});
const idParamSchema = v.object({ id: v.pipe(v.string(), v.minLength(1)) });

const app = jiraSync
  .post(
    "/claim",
    describeRoute({
      operationId: "claimJiraOutboxItem",
      tags: ["Jira Sync"],
      description: "Atomically claim the next due outbox item for the worker",
      security: [],
      responses: {
        200: {
          description: "The claimed item, or null when the queue is empty",
          content: {
            "application/json": {
              schema: resolver(v.object({ item: v.nullable(v.any()) })),
            },
          },
        },
      },
    }),
    validator("json", claimBodySchema),
    async (c) => {
      const { workerId } = c.req.valid("json");
      const item = await claimNextOutboxItem(workerId);
      return c.json({ item: item ?? null });
    },
  )
  .post(
    "/items/:id/complete",
    describeRoute({
      operationId: "completeJiraOutboxItem",
      tags: ["Jira Sync"],
      description: "Mark an outbox item as done",
      security: [],
      responses: {
        200: { description: "Item marked done" },
        404: { description: "Item not found" },
      },
    }),
    validator("param", idParamSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const ok = await completeOutboxItem(id);
      if (!ok) {
        throw new HTTPException(404, { message: "Outbox item not found" });
      }
      return c.json({ status: "done" });
    },
  )
  .post(
    "/items/:id/retry",
    describeRoute({
      operationId: "retryJiraOutboxItem",
      tags: ["Jira Sync"],
      description:
        "Schedule a retry, or dead-letter the item once attempts are exhausted",
      security: [],
      responses: {
        200: { description: "Item rescheduled or dead-lettered" },
        404: { description: "Item not found" },
      },
    }),
    validator("param", idParamSchema),
    validator("json", errorBodySchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const { error, retryDelayMs } = c.req.valid("json");
      const status = await retryOutboxItem(id, error, retryDelayMs);
      if (status === "not_found") {
        throw new HTTPException(404, { message: "Outbox item not found" });
      }
      return c.json({ status });
    },
  )
  .post(
    "/items/:id/dead",
    describeRoute({
      operationId: "deadLetterJiraOutboxItem",
      tags: ["Jira Sync"],
      description: "Move an outbox item to the dead-letter state immediately",
      security: [],
      responses: {
        200: { description: "Item dead-lettered" },
        404: { description: "Item not found" },
      },
    }),
    validator("param", idParamSchema),
    validator("json", errorBodySchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const { error } = c.req.valid("json");
      const ok = await deadLetterOutboxItem(id, error);
      if (!ok) {
        throw new HTTPException(404, { message: "Outbox item not found" });
      }
      return c.json({ status: "dead" });
    },
  )
  .get(
    "/credentials/:id",
    describeRoute({
      operationId: "getJiraSyncCredential",
      tags: ["Jira Sync"],
      description:
        "Resolve a user's Jira credential (token decrypted server-side)",
      security: [],
      responses: {
        200: { description: "The resolved credential" },
        404: { description: "Credential not found" },
      },
    }),
    validator("param", idParamSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const credential = await getSyncCredential(id);
      if (!credential) {
        throw new HTTPException(404, { message: "Credential not found" });
      }
      return c.json(credential);
    },
  )
  .post(
    "/credentials/:id/validation-result",
    describeRoute({
      operationId: "recordJiraCredentialValidation",
      tags: ["Jira Sync"],
      description: "Record the result of a worker credential validation",
      security: [],
      responses: {
        200: { description: "Validation result stored" },
        404: { description: "Credential not found" },
      },
    }),
    validator("param", idParamSchema),
    validator("json", validationResultSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const result = c.req.valid("json");
      const ok = await recordCredentialValidation(id, result);
      if (!ok) {
        throw new HTTPException(404, { message: "Credential not found" });
      }
      return c.json({ success: true });
    },
  )
  .get(
    "/items/:id/context",
    describeRoute({
      operationId: "getJiraOutboxItemContext",
      tags: ["Jira Sync"],
      description:
        "Resolve config + existing issue link + actor credential for an item",
      security: [],
      responses: {
        200: { description: "Resolved item context" },
        404: { description: "Item not found" },
      },
    }),
    validator("param", idParamSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const context = await getOutboxItemContext(id);
      if (!context) {
        throw new HTTPException(404, { message: "Outbox item not found" });
      }
      return c.json(context);
    },
  )
  .post(
    "/items/:id/issue-link",
    describeRoute({
      operationId: "recordJiraIssueLink",
      tags: ["Jira Sync"],
      description: "Persist the Jira issue created for the item's task",
      security: [],
      responses: {
        200: { description: "Issue link recorded" },
        404: { description: "Item not found or not task-scoped" },
      },
    }),
    validator("param", idParamSchema),
    validator("json", issueLinkSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const { externalId, url, title } = c.req.valid("json");
      const ok = await recordIssueLink(id, {
        externalId,
        url,
        title: title ?? null,
      });
      if (!ok) {
        throw new HTTPException(404, {
          message: "Outbox item not found or not task-scoped",
        });
      }
      return c.json({ success: true });
    },
  )
  .get(
    "/items/:id/attachment-file",
    describeRoute({
      operationId: "getJiraOutboxAttachmentFile",
      tags: ["Jira Sync"],
      description:
        "Stream the file bytes for an attachment outbox item from object storage",
      security: [],
      responses: {
        200: { description: "The attachment file bytes" },
        404: { description: "Item not an attachment, or asset missing" },
      },
    }),
    validator("param", idParamSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const asset = await getOutboxAttachmentAsset(id);
      if (!asset) {
        throw new HTTPException(404, {
          message: "Attachment asset not found",
        });
      }

      const object = await getPrivateObject(asset.objectKey);

      c.header("Content-Type", asset.mimeType);
      // The worker reads this header to name the multipart upload field.
      c.header("X-Attachment-Filename", encodeURIComponent(asset.filename));
      if (object.contentLength !== undefined) {
        c.header("Content-Length", String(object.contentLength));
      }

      return c.body(object.body as ReadableStream);
    },
  )
  .post(
    "/items/:id/attachment-link",
    describeRoute({
      operationId: "recordJiraAttachmentLink",
      tags: ["Jira Sync"],
      description: "Persist the Jira attachment created for the item's asset",
      security: [],
      responses: {
        200: { description: "Attachment link recorded" },
        404: { description: "Item not found or not task-scoped" },
      },
    }),
    validator("param", idParamSchema),
    validator("json", attachmentLinkSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const { jiraAttachmentId, url, filename } = c.req.valid("json");
      const ok = await recordAttachmentLink(id, {
        jiraAttachmentId,
        url,
        filename,
      });
      if (!ok) {
        throw new HTTPException(404, {
          message: "Outbox item not found or not task-scoped",
        });
      }
      return c.json({ success: true });
    },
  )
  .post(
    "/items/:id/attachment-unlink",
    describeRoute({
      operationId: "deleteJiraAttachmentLink",
      tags: ["Jira Sync"],
      description:
        "Remove the recorded Jira attachment link after a Jira-side delete",
      security: [],
      responses: {
        200: { description: "Attachment link removed" },
        404: { description: "Item not found or not task-scoped" },
      },
    }),
    validator("param", idParamSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const ok = await deleteAttachmentLink(id);
      if (!ok) {
        throw new HTTPException(404, {
          message: "Outbox item not found or not task-scoped",
        });
      }
      return c.json({ success: true });
    },
  )
  .post(
    "/lookups/claim",
    describeRoute({
      operationId: "claimJiraLookupRequest",
      tags: ["Jira Sync"],
      description: "Atomically claim the next pending interactive lookup",
      security: [],
      responses: {
        200: {
          description: "The claimed lookup, or null when the queue is empty",
          content: {
            "application/json": {
              schema: resolver(v.object({ lookup: v.nullable(v.any()) })),
            },
          },
        },
      },
    }),
    validator("json", claimBodySchema),
    async (c) => {
      const { workerId } = c.req.valid("json");
      const lookup = await claimNextLookupRequest(workerId);
      return c.json({ lookup: lookup ?? null });
    },
  )
  .post(
    "/lookups/:id/complete",
    describeRoute({
      operationId: "completeJiraLookupRequest",
      tags: ["Jira Sync"],
      description: "Store the result of a completed interactive lookup",
      security: [],
      responses: {
        200: { description: "Lookup result stored" },
        404: { description: "Lookup not found" },
      },
    }),
    validator("param", idParamSchema),
    validator("json", lookupResultSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const { result } = c.req.valid("json");
      const ok = await completeLookupRequest(id, result);
      if (!ok) {
        throw new HTTPException(404, { message: "Lookup not found" });
      }
      return c.json({ status: "done" });
    },
  )
  .post(
    "/lookups/:id/fail",
    describeRoute({
      operationId: "failJiraLookupRequest",
      tags: ["Jira Sync"],
      description: "Mark an interactive lookup as failed",
      security: [],
      responses: {
        200: { description: "Lookup marked failed" },
        404: { description: "Lookup not found" },
      },
    }),
    validator("param", idParamSchema),
    validator("json", lookupErrorSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const { error } = c.req.valid("json");
      const ok = await failLookupRequest(id, error);
      if (!ok) {
        throw new HTTPException(404, { message: "Lookup not found" });
      }
      return c.json({ status: "error" });
    },
  );

export default app;
