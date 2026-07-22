import { and, asc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import db, { schema } from "../database";
import { integrationTable } from "../database/schema";
import {
  defaultSlackEvents,
  normalizeSlackConfig,
  type SlackConfig,
  validateSlackConfig,
} from "../plugins/slack/config";
import { slackIntegrationSchema } from "../schemas";
import { workspaceAccess } from "../utils/workspace-access-middleware";

const slackIntegration = new Hono<{
  Variables: {
    userId: string;
    workspaceId: string;
    apiKey?: {
      id: string;
      userId: string;
      enabled: boolean;
    };
  };
}>();

function maskWebhookUrl(value: string): string {
  try {
    const url = new URL(value);
    const parts = url.pathname.split("/").filter(Boolean);
    const last = parts[parts.length - 1] ?? "";
    const maskedLast =
      last.length > 8 ? `${last.slice(0, 4)}…${last.slice(-4)}` : "••••";
    return `${url.origin}/${parts.slice(0, -1).join("/")}/${maskedLast}`;
  } catch {
    return "Configured";
  }
}

function toResponse(
  integration: {
    id: string;
    projectId: string;
    config: string;
    isActive: boolean | null;
    createdAt: Date;
    updatedAt: Date;
  },
  reminderSetting?: {
    dueDateReminderTime: string;
    dueDateReminderDays: number;
    overdueWarningTime: string;
    overdueWarningDays: number;
    dailyDigestTime: string;
    dailyDigestDaysOfWeek: unknown;
  },
) {
  const config = normalizeSlackConfig(
    JSON.parse(integration.config) as SlackConfig,
  );

  return {
    id: integration.id,
    projectId: integration.projectId,
    channelName: config.channelName ?? null,
    webhookConfigured: Boolean(config.webhookUrl),
    maskedWebhookUrl: maskWebhookUrl(config.webhookUrl),
    events: {
      ...defaultSlackEvents,
      ...(config.events ?? {}),
    },
    isActive: integration.isActive,
    dueDateReminderTime: reminderSetting?.dueDateReminderTime ?? "00:05",
    dueDateReminderDays: reminderSetting?.dueDateReminderDays ?? 3,
    overdueWarningTime: reminderSetting?.overdueWarningTime ?? "06:00",
    overdueWarningDays: reminderSetting?.overdueWarningDays ?? 1,
    dailyDigestTime: reminderSetting?.dailyDigestTime ?? "09:00",
    dailyDigestDaysOfWeek:
      (reminderSetting?.dailyDigestDaysOfWeek as number[]) ?? [1, 2, 3, 4, 5],
    createdAt: integration.createdAt,
    updatedAt: integration.updatedAt,
  };
}

async function getSlackIntegration(projectId: string) {
  const integration = await db.query.integrationTable.findFirst({
    where: and(
      eq(integrationTable.projectId, projectId),
      eq(integrationTable.type, "slack"),
    ),
  });

  if (!integration) {
    return null;
  }

  const project = await db.query.projectTable.findFirst({
    where: eq(schema.projectTable.id, projectId),
    with: {
      slackReminderSetting: true,
    },
  });

  let reminderSetting = project?.slackReminderSetting;
  if (!reminderSetting) {
    const oldest = await db
      .select()
      .from(schema.slackReminderSettingTable)
      .orderBy(asc(schema.slackReminderSettingTable.createdAt))
      .limit(1);
    reminderSetting = oldest[0];
  }

  return toResponse(integration, reminderSetting);
}

async function upsertSlackReminderSetting(
  projectId: string,
  updates: {
    dueDateReminderTime?: string;
    dueDateReminderDays?: number;
    overdueWarningTime?: string;
    overdueWarningDays?: number;
    dailyDigestTime?: string;
    dailyDigestDaysOfWeek?: number[];
  },
) {
  const project = await db.query.projectTable.findFirst({
    where: eq(schema.projectTable.id, projectId),
    with: {
      slackReminderSetting: true,
    },
  });

  const oldestSettingRes = await db
    .select()
    .from(schema.slackReminderSettingTable)
    .orderBy(asc(schema.slackReminderSettingTable.createdAt))
    .limit(1);
  const oldestSetting = oldestSettingRes[0] || {
    dueDateReminderTime: "00:05",
    dueDateReminderDays: 3,
    overdueWarningTime: "06:00",
    overdueWarningDays: 1,
    dailyDigestTime: "09:00",
    dailyDigestDaysOfWeek: [1, 2, 3, 4, 5],
  };

  const baseline = project?.slackReminderSetting || oldestSetting;

  let days = updates.dailyDigestDaysOfWeek;
  if (days) {
    days = [...days].sort((a, b) => a - b);
  }

  const merged = {
    dueDateReminderTime:
      updates.dueDateReminderTime ?? baseline.dueDateReminderTime,
    dueDateReminderDays:
      updates.dueDateReminderDays ?? baseline.dueDateReminderDays,
    overdueWarningTime:
      updates.overdueWarningTime ?? baseline.overdueWarningTime,
    overdueWarningDays:
      updates.overdueWarningDays ?? baseline.overdueWarningDays,
    dailyDigestTime: updates.dailyDigestTime ?? baseline.dailyDigestTime,
    dailyDigestDaysOfWeek: days ??
      (baseline.dailyDigestDaysOfWeek as number[]) ?? [1, 2, 3, 4, 5],
  };

  if (
    updates.dueDateReminderTime === undefined &&
    updates.dueDateReminderDays === undefined &&
    updates.overdueWarningTime === undefined &&
    updates.overdueWarningDays === undefined &&
    updates.dailyDigestTime === undefined &&
    updates.dailyDigestDaysOfWeek === undefined
  ) {
    if (project && !project.slackReminderSettingId && oldestSetting.id) {
      await db
        .update(schema.projectTable)
        .set({ slackReminderSettingId: oldestSetting.id })
        .where(eq(schema.projectTable.id, projectId));
    }
    return;
  }

  const existingSetting = await db.query.slackReminderSettingTable.findFirst({
    where: and(
      eq(
        schema.slackReminderSettingTable.dueDateReminderTime,
        merged.dueDateReminderTime,
      ),
      eq(
        schema.slackReminderSettingTable.dueDateReminderDays,
        merged.dueDateReminderDays,
      ),
      eq(
        schema.slackReminderSettingTable.overdueWarningTime,
        merged.overdueWarningTime,
      ),
      eq(
        schema.slackReminderSettingTable.overdueWarningDays,
        merged.overdueWarningDays,
      ),
      eq(
        schema.slackReminderSettingTable.dailyDigestTime,
        merged.dailyDigestTime,
      ),
      sql`${schema.slackReminderSettingTable.dailyDigestDaysOfWeek}::jsonb = ${JSON.stringify(merged.dailyDigestDaysOfWeek)}::jsonb`,
    ),
  });

  let settingId: string;
  if (existingSetting) {
    settingId = existingSetting.id;
  } else {
    const [inserted] = await db
      .insert(schema.slackReminderSettingTable)
      .values({
        dueDateReminderTime: merged.dueDateReminderTime,
        dueDateReminderDays: merged.dueDateReminderDays,
        overdueWarningTime: merged.overdueWarningTime,
        overdueWarningDays: merged.overdueWarningDays,
        dailyDigestTime: merged.dailyDigestTime,
        dailyDigestDaysOfWeek: merged.dailyDigestDaysOfWeek,
      })
      .returning({ id: schema.slackReminderSettingTable.id });
    settingId = inserted.id;
  }

  await db
    .update(schema.projectTable)
    .set({ slackReminderSettingId: settingId })
    .where(eq(schema.projectTable.id, projectId));
}

const nullableSlackIntegrationSchema = v.nullable(slackIntegrationSchema);

slackIntegration
  .get(
    "/project/:projectId",
    describeRoute({
      operationId: "getSlackIntegration",
      tags: ["Slack"],
      description: "Get Slack integration for a project",
      responses: {
        200: {
          description: "Slack integration details",
          content: {
            "application/json": {
              schema: resolver(nullableSlackIntegrationSchema),
            },
          },
        },
      },
    }),
    validator("param", v.object({ projectId: v.string() })),
    workspaceAccess.fromProject("projectId", "manage"),
    async (c) => {
      const { projectId } = c.req.valid("param");
      const integration = await getSlackIntegration(projectId);
      return c.json(integration);
    },
  )
  .post(
    "/project/:projectId",
    describeRoute({
      operationId: "createSlackIntegration",
      tags: ["Slack"],
      description: "Create or replace a Slack integration for a project",
      responses: {
        200: {
          description: "Slack integration created successfully",
          content: {
            "application/json": { schema: resolver(slackIntegrationSchema) },
          },
        },
      },
    }),
    validator("param", v.object({ projectId: v.string() })),
    validator(
      "json",
      v.object({
        webhookUrl: v.optional(v.string()),
        channelName: v.optional(v.string()),
        events: v.optional(
          v.object({
            taskCreated: v.optional(v.boolean()),
            taskStatusChanged: v.optional(v.boolean()),
            taskPriorityChanged: v.optional(v.boolean()),
            taskTitleChanged: v.optional(v.boolean()),
            taskDescriptionChanged: v.optional(v.boolean()),
            taskCommentCreated: v.optional(v.boolean()),
          }),
        ),
        dueDateReminderTime: v.optional(v.string()),
        dueDateReminderDays: v.optional(v.number()),
        overdueWarningTime: v.optional(v.string()),
        overdueWarningDays: v.optional(v.number()),
        dailyDigestTime: v.optional(v.string()),
        dailyDigestDaysOfWeek: v.optional(v.array(v.number())),
      }),
    ),
    workspaceAccess.fromProject("projectId", "manage"),
    async (c) => {
      const { projectId } = c.req.valid("param");
      const body = c.req.valid("json");

      const config = normalizeSlackConfig({
        webhookUrl: body.webhookUrl,
        channelName: body.channelName,
        events: body.events,
      });

      const validation = await validateSlackConfig(config);
      if (!validation.valid) {
        throw new HTTPException(400, {
          message: validation.errors?.join(", ") ?? "Invalid config",
        });
      }

      const existing = await db.query.integrationTable.findFirst({
        where: and(
          eq(integrationTable.projectId, projectId),
          eq(integrationTable.type, "slack"),
        ),
      });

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
          type: "slack",
          config: JSON.stringify(config),
          isActive: true,
        });
      }

      await upsertSlackReminderSetting(projectId, {
        dueDateReminderTime: body.dueDateReminderTime,
        dueDateReminderDays: body.dueDateReminderDays,
        overdueWarningTime: body.overdueWarningTime,
        overdueWarningDays: body.overdueWarningDays,
        dailyDigestTime: body.dailyDigestTime,
        dailyDigestDaysOfWeek: body.dailyDigestDaysOfWeek,
      });

      const integration = await getSlackIntegration(projectId);
      return c.json(integration);
    },
  )
  .patch(
    "/project/:projectId",
    describeRoute({
      operationId: "updateSlackIntegration",
      tags: ["Slack"],
      description: "Update Slack integration settings",
      responses: {
        200: {
          description: "Slack integration updated successfully",
          content: {
            "application/json": { schema: resolver(slackIntegrationSchema) },
          },
        },
      },
    }),
    validator("param", v.object({ projectId: v.string() })),
    validator(
      "json",
      v.object({
        webhookUrl: v.optional(v.string()),
        channelName: v.optional(v.nullable(v.string())),
        isActive: v.optional(v.boolean()),
        events: v.optional(
          v.object({
            taskCreated: v.optional(v.boolean()),
            taskStatusChanged: v.optional(v.boolean()),
            taskPriorityChanged: v.optional(v.boolean()),
            taskTitleChanged: v.optional(v.boolean()),
            taskDescriptionChanged: v.optional(v.boolean()),
            taskCommentCreated: v.optional(v.boolean()),
          }),
        ),
        dueDateReminderTime: v.optional(v.string()),
        dueDateReminderDays: v.optional(v.number()),
        overdueWarningTime: v.optional(v.string()),
        overdueWarningDays: v.optional(v.number()),
        dailyDigestTime: v.optional(v.string()),
        dailyDigestDaysOfWeek: v.optional(v.array(v.number())),
      }),
    ),
    workspaceAccess.fromProject("projectId", "manage"),
    async (c) => {
      const { projectId } = c.req.valid("param");
      const body = c.req.valid("json");

      const existing = await db.query.integrationTable.findFirst({
        where: and(
          eq(integrationTable.projectId, projectId),
          eq(integrationTable.type, "slack"),
        ),
      });

      if (!existing) {
        throw new HTTPException(404, {
          message: "Slack integration not found",
        });
      }

      const currentConfig = normalizeSlackConfig(
        JSON.parse(existing.config) as SlackConfig,
      );
      const nextConfig = normalizeSlackConfig({
        webhookUrl: body.webhookUrl?.trim() || currentConfig.webhookUrl,
        channelName:
          body.channelName === undefined
            ? currentConfig.channelName
            : (body.channelName ?? undefined),
        events: {
          ...(currentConfig.events ?? {}),
          ...(body.events ?? {}),
        },
      });

      const validation = await validateSlackConfig(nextConfig);
      if (!validation.valid) {
        throw new HTTPException(400, {
          message: validation.errors?.join(", ") ?? "Invalid config",
        });
      }

      await db
        .update(integrationTable)
        .set({
          config: JSON.stringify(nextConfig),
          isActive:
            body.isActive !== undefined
              ? body.isActive
              : (existing.isActive ?? true),
          updatedAt: new Date(),
        })
        .where(eq(integrationTable.id, existing.id));

      await upsertSlackReminderSetting(projectId, {
        dueDateReminderTime: body.dueDateReminderTime,
        dueDateReminderDays: body.dueDateReminderDays,
        overdueWarningTime: body.overdueWarningTime,
        overdueWarningDays: body.overdueWarningDays,
        dailyDigestTime: body.dailyDigestTime,
        dailyDigestDaysOfWeek: body.dailyDigestDaysOfWeek,
      });

      const integration = await getSlackIntegration(projectId);
      return c.json(integration);
    },
  )
  .delete(
    "/project/:projectId",
    describeRoute({
      operationId: "deleteSlackIntegration",
      tags: ["Slack"],
      description: "Delete Slack integration for a project",
      responses: {
        200: {
          description: "Slack integration deleted successfully",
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
          eq(integrationTable.type, "slack"),
        ),
      });

      if (!existing) {
        throw new HTTPException(404, {
          message: "Slack integration not found",
        });
      }

      await db
        .delete(integrationTable)
        .where(eq(integrationTable.id, existing.id));
      return c.json({ success: true });
    },
  );

export default slackIntegration;
