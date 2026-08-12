import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import { requireWorkspaceAdmin } from "../utils/validate-workspace-access";
import { workspaceAccess } from "../utils/workspace-access-middleware";
import { enumerateLocalDates, isValidLocalDate } from "./date-utils";
import {
  createMonitoringIgnore,
  endMonitoringIgnore,
  getMemberMonitoring,
  getMonitoringOverview,
  getMonitoringPolicy,
  getMonitoringRun,
  getMyMonitoring,
  listMonitoringIgnores,
  queueMonitoringRun,
  removeMonitoringIgnore,
  saveMonitoringPolicy,
} from "./service";
import { MAX_RECOMPUTE_DAYS, MONITORING_STATUSES } from "./types";
import "./event-handlers";

const workspaceParam = v.object({ workspaceId: v.string() });
const periodQuery = v.object({
  period: v.optional(
    v.picklist(["today", "this_week", "this_month", "this_year", "custom"]),
    "this_week",
  ),
  from: v.optional(v.string()),
  to: v.optional(v.string()),
});
const policyInput = v.object({
  id: v.optional(v.string()),
  name: v.pipe(v.string(), v.minLength(1)),
  timezone: v.string(),
  workingDays: v.array(v.number()),
  requiredMinutesPerDay: v.number(),
  allowedVarianceMinutes: v.number(),
  overLoggedThresholdMinutes: v.number(),
  maxEntryMinutes: v.number(),
  submissionDeadlineTime: v.string(),
  submissionGraceDays: v.number(),
  selfViewEnabled: v.boolean(),
  isEnabled: v.boolean(),
  effectiveFrom: v.string(),
  effectiveTo: v.nullable(v.string()),
});

function featureEnabled() {
  return process.env.ENABLE_TIME_LOG_MONITORING === "true";
}

const monitoring = new Hono<{
  Variables: { userId: string; workspaceId: string };
}>()
  .use("*", async (_c, next) => {
    if (!featureEnabled()) {
      throw new HTTPException(404, {
        message: "Time log monitoring is disabled",
      });
    }
    await next();
  })
  .get(
    "/workspaces/:workspaceId/policy",
    describeRoute({
      operationId: "getTimeLogMonitoringPolicy",
      tags: ["Time Log Monitoring"],
      responses: {
        200: {
          description: "Policy and version history",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
      },
    }),
    validator("param", workspaceParam),
    workspaceAccess.fromParam("workspaceId"),
    async (c) => {
      const { workspaceId } = c.req.valid("param");
      await requireWorkspaceAdmin(c.get("userId"), workspaceId);
      return c.json(await getMonitoringPolicy(workspaceId));
    },
  )
  .put(
    "/workspaces/:workspaceId/policy",
    describeRoute({
      operationId: "saveTimeLogMonitoringPolicy",
      tags: ["Time Log Monitoring"],
      responses: {
        200: {
          description: "Saved effective-dated policy",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
      },
    }),
    validator("param", workspaceParam),
    validator("json", policyInput),
    workspaceAccess.fromParam("workspaceId"),
    async (c) => {
      const { workspaceId } = c.req.valid("param");
      const actorId = c.get("userId");
      await requireWorkspaceAdmin(actorId, workspaceId);
      const policy = await saveMonitoringPolicy({
        workspaceId,
        actorId,
        input: c.req.valid("json"),
      });
      return c.json(policy);
    },
  )
  .get(
    "/workspaces/:workspaceId/ignore-list",
    describeRoute({
      operationId: "getTimeLogMonitoringIgnoreList",
      tags: ["Time Log Monitoring"],
      responses: {
        200: {
          description: "Ignore list",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
      },
    }),
    validator("param", workspaceParam),
    workspaceAccess.fromParam("workspaceId"),
    async (c) => {
      const { workspaceId } = c.req.valid("param");
      await requireWorkspaceAdmin(c.get("userId"), workspaceId);
      return c.json(await listMonitoringIgnores(workspaceId));
    },
  )
  .post(
    "/workspaces/:workspaceId/ignore-list",
    describeRoute({
      operationId: "createTimeLogMonitoringIgnore",
      tags: ["Time Log Monitoring"],
      responses: {
        200: {
          description: "Created ignore entry",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
      },
    }),
    validator("param", workspaceParam),
    validator(
      "json",
      v.object({
        userId: v.string(),
        reason: v.optional(v.string()),
        effectiveFrom: v.string(),
        effectiveTo: v.optional(v.string()),
      }),
    ),
    workspaceAccess.fromParam("workspaceId"),
    async (c) => {
      const { workspaceId } = c.req.valid("param");
      const actorId = c.get("userId");
      await requireWorkspaceAdmin(actorId, workspaceId);
      return c.json(
        await createMonitoringIgnore({
          workspaceId,
          actorId,
          ...c.req.valid("json"),
        }),
      );
    },
  )
  .patch(
    "/workspaces/:workspaceId/ignore-list/:ignoreId",
    describeRoute({
      operationId: "endTimeLogMonitoringIgnore",
      tags: ["Time Log Monitoring"],
      responses: {
        200: {
          description: "Ended ignore entry",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
      },
    }),
    validator(
      "param",
      v.object({ workspaceId: v.string(), ignoreId: v.string() }),
    ),
    validator("json", v.object({ effectiveTo: v.string() })),
    workspaceAccess.fromParam("workspaceId"),
    async (c) => {
      const { workspaceId, ignoreId } = c.req.valid("param");
      const actorId = c.get("userId");
      await requireWorkspaceAdmin(actorId, workspaceId);
      return c.json(
        await endMonitoringIgnore({
          workspaceId,
          ignoreId,
          actorId,
          effectiveTo: c.req.valid("json").effectiveTo,
        }),
      );
    },
  )
  .delete(
    "/workspaces/:workspaceId/ignore-list/:ignoreId",
    describeRoute({
      operationId: "removeTimeLogMonitoringIgnore",
      tags: ["Time Log Monitoring"],
      responses: {
        200: {
          description: "Removed ignore entry",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
      },
    }),
    validator(
      "param",
      v.object({ workspaceId: v.string(), ignoreId: v.string() }),
    ),
    workspaceAccess.fromParam("workspaceId"),
    async (c) => {
      const { workspaceId, ignoreId } = c.req.valid("param");
      const actorId = c.get("userId");
      await requireWorkspaceAdmin(actorId, workspaceId);
      return c.json(
        await removeMonitoringIgnore({
          workspaceId,
          ignoreId,
          actorId,
        }),
      );
    },
  )
  .get(
    "/workspaces/:workspaceId/overview",
    describeRoute({
      operationId: "getTimeLogMonitoringOverview",
      tags: ["Time Log Monitoring"],
      responses: {
        200: {
          description: "Workspace compliance overview",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
      },
    }),
    validator("param", workspaceParam),
    validator(
      "query",
      v.object({
        ...periodQuery.entries,
        status: v.optional(v.picklist(MONITORING_STATUSES)),
        search: v.optional(v.string()),
        teamId: v.optional(v.string()),
      }),
    ),
    workspaceAccess.fromParam("workspaceId"),
    async (c) => {
      const { workspaceId } = c.req.valid("param");
      await requireWorkspaceAdmin(c.get("userId"), workspaceId);
      return c.json(
        await getMonitoringOverview({ workspaceId, ...c.req.valid("query") }),
      );
    },
  )
  .get(
    "/workspaces/:workspaceId/members/:userId",
    describeRoute({
      operationId: "getMemberTimeLogMonitoring",
      tags: ["Time Log Monitoring"],
      responses: {
        200: {
          description: "Member daily compliance",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
      },
    }),
    validator(
      "param",
      v.object({ workspaceId: v.string(), userId: v.string() }),
    ),
    validator("query", periodQuery),
    workspaceAccess.fromParam("workspaceId"),
    async (c) => {
      const { workspaceId, userId } = c.req.valid("param");
      await requireWorkspaceAdmin(c.get("userId"), workspaceId);
      return c.json(
        await getMemberMonitoring({
          workspaceId,
          userId,
          ...c.req.valid("query"),
        }),
      );
    },
  )
  .get(
    "/workspaces/:workspaceId/me",
    describeRoute({
      operationId: "getMyTimeLogMonitoring",
      tags: ["Time Log Monitoring"],
      responses: {
        200: {
          description: "Current user's daily compliance",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
      },
    }),
    validator("param", workspaceParam),
    validator("query", periodQuery),
    workspaceAccess.fromParam("workspaceId"),
    async (c) => {
      const { workspaceId } = c.req.valid("param");
      return c.json(
        await getMyMonitoring({
          workspaceId,
          userId: c.get("userId"),
          ...c.req.valid("query"),
        }),
      );
    },
  )
  .post(
    "/workspaces/:workspaceId/recompute",
    describeRoute({
      operationId: "recomputeTimeLogMonitoring",
      tags: ["Time Log Monitoring"],
      responses: {
        202: {
          description: "Recompute queued",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
      },
    }),
    validator("param", workspaceParam),
    validator("json", v.object({ fromDate: v.string(), toDate: v.string() })),
    workspaceAccess.fromParam("workspaceId"),
    async (c) => {
      const { workspaceId } = c.req.valid("param");
      const actorId = c.get("userId");
      await requireWorkspaceAdmin(actorId, workspaceId);
      const { fromDate, toDate } = c.req.valid("json");
      if (
        !isValidLocalDate(fromDate) ||
        !isValidLocalDate(toDate) ||
        fromDate > toDate
      ) {
        throw new HTTPException(400, {
          message: "Invalid recompute date range",
        });
      }
      const dates = enumerateLocalDates(fromDate, toDate);
      if (!dates.length || dates.length > MAX_RECOMPUTE_DAYS) {
        throw new HTTPException(400, {
          message: `Recompute range must be between 1 and ${MAX_RECOMPUTE_DAYS} days`,
        });
      }
      return c.json(
        await queueMonitoringRun({ workspaceId, fromDate, toDate, actorId }),
        202,
      );
    },
  )
  .get(
    "/workspaces/:workspaceId/runs/:runId",
    describeRoute({
      operationId: "getTimeLogMonitoringRun",
      tags: ["Time Log Monitoring"],
      responses: {
        200: {
          description: "Recompute run status",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
      },
    }),
    validator(
      "param",
      v.object({ workspaceId: v.string(), runId: v.string() }),
    ),
    workspaceAccess.fromParam("workspaceId"),
    async (c) => {
      const { workspaceId, runId } = c.req.valid("param");
      await requireWorkspaceAdmin(c.get("userId"), workspaceId);
      return c.json(await getMonitoringRun(workspaceId, runId));
    },
  );

export default monitoring;
