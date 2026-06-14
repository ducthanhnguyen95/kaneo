import { Hono } from "hono";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import {
  deleteJiraCredential,
  getJiraCredentialStatus,
  listJiraIssueTypes,
  listJiraProjects,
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

const projectSummarySchema = v.object({
  id: v.string(),
  key: v.string(),
  name: v.string(),
});

const issueTypeSummarySchema = v.object({
  id: v.string(),
  name: v.string(),
  subtask: v.boolean(),
});

const siteUrlQuerySchema = v.object({
  siteUrl: v.optional(v.string()),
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
  .get(
    "/projects",
    describeRoute({
      operationId: "listJiraProjects",
      tags: ["Jira"],
      description:
        "List Jira projects the connected user can browse (for project picker)",
      responses: {
        200: {
          description: "Jira projects",
          content: {
            "application/json": {
              schema: resolver(v.array(projectSummarySchema)),
            },
          },
        },
      },
    }),
    validator("query", siteUrlQuerySchema),
    async (c) => {
      const userId = c.get("userId");
      const { siteUrl } = c.req.valid("query");
      return c.json(await listJiraProjects(userId, siteUrl));
    },
  )
  .get(
    "/projects/:projectKey/issue-types",
    describeRoute({
      operationId: "listJiraIssueTypes",
      tags: ["Jira"],
      description: "List issue types available in a Jira project",
      responses: {
        200: {
          description: "Jira issue types",
          content: {
            "application/json": {
              schema: resolver(v.array(issueTypeSummarySchema)),
            },
          },
        },
      },
    }),
    validator("param", v.object({ projectKey: v.string() })),
    validator("query", siteUrlQuerySchema),
    async (c) => {
      const userId = c.get("userId");
      const { projectKey } = c.req.valid("param");
      const { siteUrl } = c.req.valid("query");
      return c.json(await listJiraIssueTypes(userId, projectKey, siteUrl));
    },
  );

export default jira;
