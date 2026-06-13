import { Hono } from "hono";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import {
  deleteJiraCredential,
  getJiraCredentialStatus,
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
  );

export default jira;
