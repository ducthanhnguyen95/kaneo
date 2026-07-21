import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import db from "../database";
import { integrationTable } from "../database/schema";
import {
  getDefaultJiraConfig,
  type JiraConfig,
  validateJiraConfig,
} from "../plugins/jira/config";
import { workspaceAccess } from "../utils/workspace-access-middleware";

/**
 * WEB-PROJ-CFG (backend): per-project Jira integration config. Mirrors the
 * other integration routers (slack/github) and stores config in the shared
 * `integration` table with `type = "jira"`. No secrets live here — user Jira
 * tokens are stored per-user in `jira_user_credential`.
 */
const jiraIntegration = new Hono<{
  Variables: {
    userId: string;
    workspaceId: string;
    apiKey?: { id: string; userId: string; enabled: boolean };
  };
}>();

const jiraIntegrationResponseSchema = v.object({
  id: v.string(),
  projectId: v.string(),
  isActive: v.boolean(),
  config: v.any(),
  createdAt: v.date(),
  updatedAt: v.date(),
});

const nullableResponseSchema = v.nullable(jiraIntegrationResponseSchema);

const saveConfigSchema = v.object({
  siteUrl: v.pipe(v.string(), v.url()),
  jiraProjectKey: v.pipe(v.string(), v.minLength(1)),
  defaultIssueType: v.optional(v.pipe(v.string(), v.minLength(1))),
  createIssueOnTaskCreated: v.optional(v.boolean()),
  statusMapping: v.optional(v.record(v.string(), v.string())),
  priorityMapping: v.optional(v.record(v.string(), v.string())),
  startDateFieldId: v.optional(v.string()),
  syncFields: v.optional(
    v.object({
      status: v.optional(v.boolean()),
      assignee: v.optional(v.boolean()),
      title: v.optional(v.boolean()),
      description: v.optional(v.boolean()),
      priority: v.optional(v.boolean()),
      comment: v.optional(v.boolean()),
      dueDate: v.optional(v.boolean()),
      startDate: v.optional(v.boolean()),
      estimate: v.optional(v.boolean()),
      attachment: v.optional(v.boolean()),
      labels: v.optional(v.boolean()),
    }),
  ),
});

function toResponse(integration: {
  id: string;
  projectId: string;
  config: string;
  isActive: boolean | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  let config: JiraConfig | null = null;
  try {
    config = JSON.parse(integration.config) as JiraConfig;
  } catch {
    config = null;
  }

  return {
    id: integration.id,
    projectId: integration.projectId,
    isActive: integration.isActive ?? false,
    config,
    createdAt: integration.createdAt,
    updatedAt: integration.updatedAt,
  };
}

async function getJiraIntegration(projectId: string) {
  const integration = await db.query.integrationTable.findFirst({
    where: and(
      eq(integrationTable.projectId, projectId),
      eq(integrationTable.type, "jira"),
    ),
  });

  return integration ? toResponse(integration) : null;
}

jiraIntegration
  .get(
    "/project/:projectId",
    describeRoute({
      operationId: "getJiraIntegration",
      tags: ["Jira"],
      description: "Get Jira integration config for a project",
      responses: {
        200: {
          description: "Jira integration details",
          content: {
            "application/json": { schema: resolver(nullableResponseSchema) },
          },
        },
      },
    }),
    validator("param", v.object({ projectId: v.string() })),
    workspaceAccess.fromProject("projectId", "manage"),
    async (c) => {
      const { projectId } = c.req.valid("param");
      return c.json(await getJiraIntegration(projectId));
    },
  )
  .post(
    "/project/:projectId",
    describeRoute({
      operationId: "saveJiraIntegration",
      tags: ["Jira"],
      description:
        "Create or replace the Jira integration config for a project",
      responses: {
        200: {
          description: "Jira integration saved",
          content: {
            "application/json": {
              schema: resolver(jiraIntegrationResponseSchema),
            },
          },
        },
      },
    }),
    validator("param", v.object({ projectId: v.string() })),
    validator("json", saveConfigSchema),
    workspaceAccess.fromProject("projectId", "manage"),
    async (c) => {
      const { projectId } = c.req.valid("param");
      const body = c.req.valid("json");

      const existing = await db.query.integrationTable.findFirst({
        where: and(
          eq(integrationTable.projectId, projectId),
          eq(integrationTable.type, "jira"),
        ),
      });

      const previous: Partial<JiraConfig> = existing
        ? (() => {
            try {
              return JSON.parse(existing.config) as JiraConfig;
            } catch {
              return {};
            }
          })()
        : {};

      const config: JiraConfig = {
        ...getDefaultJiraConfig(
          body.siteUrl,
          body.jiraProjectKey,
          body.defaultIssueType ?? previous.defaultIssueType ?? "Task",
        ),
        createIssueOnTaskCreated:
          body.createIssueOnTaskCreated ??
          previous.createIssueOnTaskCreated ??
          true,
        statusMapping: body.statusMapping ?? previous.statusMapping ?? {},
        priorityMapping: body.priorityMapping ?? previous.priorityMapping ?? {},
        startDateFieldId:
          body.startDateFieldId ?? previous.startDateFieldId ?? undefined,
        // Merge over defaults + previous so partial updates keep other toggles.
        syncFields: {
          ...previous.syncFields,
          ...body.syncFields,
        },
      };

      const validation = await validateJiraConfig(config);
      if (!validation.valid) {
        throw new HTTPException(400, {
          message: validation.errors?.join(", ") ?? "Invalid Jira config",
        });
      }

      if (existing) {
        await db
          .update(integrationTable)
          .set({
            config: JSON.stringify(config),
            isActive: true,
            updatedAt: new Date(),
          })
          .where(eq(integrationTable.id, existing.id));
      } else {
        await db.insert(integrationTable).values({
          projectId,
          type: "jira",
          config: JSON.stringify(config),
          isActive: true,
        });
      }

      return c.json(await getJiraIntegration(projectId));
    },
  )
  .patch(
    "/project/:projectId",
    describeRoute({
      operationId: "updateJiraIntegration",
      tags: ["Jira"],
      description: "Toggle the Jira integration active state (pause/resume)",
      responses: {
        200: {
          description: "Jira integration updated",
          content: {
            "application/json": {
              schema: resolver(jiraIntegrationResponseSchema),
            },
          },
        },
      },
    }),
    validator("param", v.object({ projectId: v.string() })),
    validator("json", v.object({ isActive: v.boolean() })),
    workspaceAccess.fromProject("projectId", "manage"),
    async (c) => {
      const { projectId } = c.req.valid("param");
      const { isActive } = c.req.valid("json");

      const existing = await db.query.integrationTable.findFirst({
        where: and(
          eq(integrationTable.projectId, projectId),
          eq(integrationTable.type, "jira"),
        ),
      });

      if (!existing) {
        throw new HTTPException(404, {
          message: "Jira integration not found",
        });
      }

      await db
        .update(integrationTable)
        .set({ isActive, updatedAt: new Date() })
        .where(eq(integrationTable.id, existing.id));

      return c.json(await getJiraIntegration(projectId));
    },
  )
  .delete(
    "/project/:projectId",
    describeRoute({
      operationId: "deleteJiraIntegration",
      tags: ["Jira"],
      description: "Delete the Jira integration config for a project",
      responses: {
        200: {
          description: "Jira integration deleted",
          content: {
            "application/json": {
              schema: resolver(v.object({ success: v.boolean() })),
            },
          },
        },
      },
    }),
    validator("param", v.object({ projectId: v.string() })),
    workspaceAccess.fromProject("projectId", "manage"),
    async (c) => {
      const { projectId } = c.req.valid("param");

      const existing = await db.query.integrationTable.findFirst({
        where: and(
          eq(integrationTable.projectId, projectId),
          eq(integrationTable.type, "jira"),
        ),
      });

      if (!existing) {
        throw new HTTPException(404, {
          message: "Jira integration not found",
        });
      }

      await db
        .delete(integrationTable)
        .where(eq(integrationTable.id, existing.id));

      return c.json({ success: true });
    },
  );

export default jiraIntegration;
