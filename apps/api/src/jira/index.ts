import { Hono } from "hono";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import {
  createJiraLookup,
  deleteJiraCredential,
  getJiraCredentialStatus,
  getJiraLookup,
  saveJiraCredential,
} from "./service";

const credentialStatusSchema = v.object({
  connected: v.boolean(),
  siteUrl: v.nullable(v.string()),
  jiraEmail: v.nullable(v.string()),
  isValid: v.boolean(),
  displayName: v.nullable(v.string()),
  jiraAccountId: v.nullable(v.string()),
  lastValidatedAt: v.nullable(v.string()),
  lastError: v.nullable(v.string()),
});

const saveCredentialSchema = v.object({
  siteUrl: v.pipe(v.string(), v.url()),
  jiraEmail: v.pipe(v.string(), v.email()),
  apiToken: v.pipe(v.string(), v.minLength(1)),
});

const createLookupSchema = v.object({
  type: v.picklist(["projects", "issue_types"]),
  projectKey: v.optional(v.string()),
  siteUrl: v.optional(v.string()),
});

const lookupResultSchema = v.object({
  status: v.picklist(["pending", "processing", "done", "error"]),
  result: v.nullable(v.any()),
  error: v.nullable(v.string()),
});

const jira = new Hono<{ Variables: { userId: string } }>()
  .get(
    "/credential",
    describeRoute({
      operationId: "getJiraCredentialStatus",
      tags: ["Jira"],
      description: "Get the current user's Jira connection status",
      responses: {
        200: {
          description: "Jira connection status",
          content: {
            "application/json": { schema: resolver(credentialStatusSchema) },
          },
        },
      },
    }),
    async (c) => {
      const userId = c.get("userId");
      return c.json(await getJiraCredentialStatus(userId));
    },
  )
  .post(
    "/credential",
    describeRoute({
      operationId: "saveJiraCredential",
      tags: ["Jira"],
      description:
        "Save the user's Jira email + API token (encrypted) and enqueue validation",
      responses: {
        200: {
          description: "Updated Jira connection status",
          content: {
            "application/json": { schema: resolver(credentialStatusSchema) },
          },
        },
      },
    }),
    validator("json", saveCredentialSchema),
    async (c) => {
      const userId = c.get("userId");
      const body = c.req.valid("json");
      return c.json(await saveJiraCredential(userId, body));
    },
  )
  .delete(
    "/credential",
    describeRoute({
      operationId: "deleteJiraCredential",
      tags: ["Jira"],
      description: "Disconnect the user's Jira credential",
      responses: {
        200: {
          description: "Credential deleted",
          content: {
            "application/json": {
              schema: resolver(v.object({ success: v.boolean() })),
            },
          },
        },
      },
    }),
    async (c) => {
      const userId = c.get("userId");
      await deleteJiraCredential(userId);
      return c.json({ success: true });
    },
  )
  .post(
    "/lookups",
    describeRoute({
      operationId: "createJiraLookup",
      tags: ["Jira"],
      description:
        "Enqueue an interactive Jira lookup (project / issue-type picker) for the worker to resolve; poll GET /lookups/:id for the result",
      responses: {
        200: {
          description: "The enqueued lookup id",
          content: {
            "application/json": {
              schema: resolver(v.object({ id: v.string() })),
            },
          },
        },
      },
    }),
    validator("json", createLookupSchema),
    async (c) => {
      const userId = c.get("userId");
      const body = c.req.valid("json");
      return c.json(await createJiraLookup(userId, body));
    },
  )
  .get(
    "/lookups/:id",
    describeRoute({
      operationId: "getJiraLookup",
      tags: ["Jira"],
      description: "Poll the result of a previously enqueued Jira lookup",
      responses: {
        200: {
          description: "Current lookup state",
          content: {
            "application/json": { schema: resolver(lookupResultSchema) },
          },
        },
        404: { description: "Lookup not found" },
      },
    }),
    validator("param", v.object({ id: v.string() })),
    async (c) => {
      const userId = c.get("userId");
      const { id } = c.req.valid("param");
      return c.json(await getJiraLookup(userId, id));
    },
  );

export default jira;
