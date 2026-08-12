import { and, desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import db from "../database";
import {
  auditLogTable,
  projectTable,
  userTable,
  workspaceTable,
  workspaceUserTable,
} from "../database/schema";
import { subscribeToEvent } from "../events";
import { workspaceAccess } from "../utils/workspace-access-middleware";

// Reusable utility to compute changes between old and new state
export function calculateDeepDiff(
  oldObj: any,
  newObj: any,
): Array<{ field: string; oldValue: any; newValue: any }> {
  const changes: Array<{ field: string; oldValue: any; newValue: any }> = [];
  if (!oldObj || !newObj) return changes;

  const ignoredFields = [
    "updatedAt",
    "createdAt",
    "id",
    "projectId",
    "workspaceId",
    "slug",
    "position",
    "slackReminderSettingId",
  ];

  const allKeys = Array.from(
    new Set([...Object.keys(oldObj), ...Object.keys(newObj)]),
  );

  for (const key of allKeys) {
    if (ignoredFields.includes(key)) continue;

    const oldValue = oldObj[key];
    const newValue = newObj[key];

    // Normalize Dates
    const isOldDate = oldValue instanceof Date;
    const isNewDate = newValue instanceof Date;
    if (isOldDate && isNewDate) {
      if (oldValue.getTime() !== newValue.getTime()) {
        changes.push({
          field: key,
          oldValue: oldValue.toISOString(),
          newValue: newValue.toISOString(),
        });
      }
      continue;
    }

    if (oldValue !== newValue) {
      changes.push({
        field: key,
        oldValue: oldValue === undefined ? null : oldValue,
        newValue: newValue === undefined ? null : newValue,
      });
    }
  }
  return changes;
}

// Function to resolve entity type from event action prefix
function getEntityType(action: string): string {
  if (action.startsWith("workspace.")) return "workspace";
  if (action.startsWith("project.")) return "project";
  if (action.startsWith("column.")) return "column";
  if (action.startsWith("task.")) return "task";
  if (action.startsWith("sprint")) return "sprint";
  if (action.startsWith("label.")) return "label";
  if (action.startsWith("time_log_policy.")) return "time_log_policy";
  if (action.startsWith("time_log_ignore.")) return "time_log_ignore";
  if (action.startsWith("time_log_recompute.")) return "time_log_recompute";
  return "unknown";
}

// Generic helper to process and insert an audit log entry
async function logSystemEvent(eventType: string, data: any) {
  // 1. Resolve Actor ID
  let actorId = data.userId || data.currentUserId || data.ownerId;
  if (!actorId && data.initiatorId) {
    actorId = data.initiatorId.split(":")[0];
  }

  // 2. Resolve Actor username/email
  let userName = data.userName || data.ownerEmail;
  let userEmail = data.userEmail || data.ownerEmail;
  if (actorId && (!userName || !userEmail)) {
    const [usr] = await db
      .select({ name: userTable.name, email: userTable.email })
      .from(userTable)
      .where(eq(userTable.id, actorId))
      .limit(1);
    if (usr) {
      userName = usr.name;
      userEmail = usr.email;
    }
  }
  if (!userName) userName = "Anonymous";

  // 3. Resolve Project Name and Workspace ID from projectId if needed
  let workspaceId = data.workspaceId || null;
  let projectName = data.projectName || null;

  if (data.projectId) {
    const [proj] = await db
      .select({
        name: projectTable.name,
        workspaceId: projectTable.workspaceId,
      })
      .from(projectTable)
      .where(eq(projectTable.id, data.projectId))
      .limit(1);
    if (proj) {
      projectName = projectName || proj.name;
      workspaceId = workspaceId || proj.workspaceId;
    }
  }

  // 4. Resolve Workspace Name
  let workspaceName = data.workspaceName;
  if (workspaceId && !workspaceName) {
    const [ws] = await db
      .select({ name: workspaceTable.name })
      .from(workspaceTable)
      .where(eq(workspaceTable.id, workspaceId))
      .limit(1);
    workspaceName = ws?.name;
  }

  // 5. Calculate & Normalize Changes
  let finalChanges: any = null;
  if (data.changes) {
    if (Array.isArray(data.changes)) {
      finalChanges = data.changes;
    } else if (typeof data.changes === "object") {
      finalChanges = Object.entries(data.changes).map(
        ([field, val]: [string, any]) => ({
          field,
          oldValue: val?.oldValue === undefined ? null : val.oldValue,
          newValue: val?.newValue === undefined ? null : val.newValue,
        }),
      );
    }
  } else if (data.oldData && data.newData) {
    finalChanges = calculateDeepDiff(data.oldData, data.newData);
  } else {
    if (eventType === "task.status_changed") {
      finalChanges = [
        {
          field: "status",
          oldValue: data.oldStatus || null,
          newValue: data.newStatus || null,
        },
      ];
    } else if (eventType === "task.priority_changed") {
      finalChanges = [
        {
          field: "priority",
          oldValue: data.oldPriority || null,
          newValue: data.newPriority || null,
        },
      ];
    } else if (eventType === "task.assignee_changed") {
      finalChanges = [
        {
          field: "assignee",
          oldValue: data.oldAssignee || null,
          newValue: data.newAssignee || null,
        },
      ];
    } else if (eventType === "task.unassigned") {
      finalChanges = [
        {
          field: "assignee",
          oldValue: data.oldAssigneeId || null,
          newValue: null,
        },
      ];
    } else if (eventType === "task.due_date_changed") {
      finalChanges = [
        {
          field: "dueDate",
          oldValue: data.oldDueDate || null,
          newValue: data.newDueDate || null,
        },
      ];
    } else if (eventType === "task.title_changed") {
      finalChanges = [
        {
          field: "title",
          oldValue: data.oldTitle || null,
          newValue: data.newTitle || null,
        },
      ];
    } else if (eventType === "task.estimated_time_changed") {
      finalChanges = [
        {
          field: "estimatedTime",
          oldValue: data.oldEstimatedTime || null,
          newValue: data.newEstimatedTime || null,
        },
      ];
    } else if (eventType === "task.progress_changed") {
      finalChanges = [
        {
          field: "progress",
          oldValue: data.oldProgress || null,
          newValue: data.newProgress || null,
        },
      ];
    } else if (eventType === "task.parent_changed") {
      finalChanges = [
        {
          field: "parentId",
          oldValue: data.oldParentTitle || data.oldParentId || null,
          newValue: data.newParentTitle || data.newParentId || null,
        },
      ];
    } else if (eventType === "task.sprint_changed") {
      finalChanges = [
        {
          field: "sprintId",
          oldValue: data.oldSprintName || data.oldSprintId || null,
          newValue: data.newSprintName || data.newSprintId || null,
        },
      ];
    } else if (eventType === "workspace.member_invited") {
      finalChanges = [
        {
          field: "email",
          oldValue: null,
          newValue: data.snapshot?.email || data.email || null,
        },
        {
          field: "role",
          oldValue: null,
          newValue: data.snapshot?.role || data.role || null,
        },
      ];
    } else if (eventType === "workspace.member_joined") {
      finalChanges = [
        {
          field: "role",
          oldValue: null,
          newValue: data.snapshot?.role || null,
        },
      ];
    } else if (eventType === "workspace.member_removed") {
      finalChanges = [
        {
          field: "role",
          oldValue: data.snapshot?.role || null,
          newValue: null,
        },
      ];
    } else if (eventType === "workspace.member_updated") {
      finalChanges = [
        {
          field: "role",
          oldValue: null,
          newValue: data.snapshot?.role || null,
        },
      ];
    }
  }

  // 6. Insert audit log
  await db.insert(auditLogTable).values({
    workspaceId: workspaceId,
    workspaceName: workspaceName || null,
    projectId: data.projectId || null,
    projectName: projectName || null,
    userId: actorId || null,
    userName: userName || null,
    userEmail: userEmail || null,
    action: eventType,
    entityType: getEntityType(eventType),
    entityId:
      data.entityId ||
      data.id ||
      data.taskId ||
      data.projectId ||
      data.workspaceId ||
      "",
    entityName: data.entityName || data.name || data.title || "",
    changes: finalChanges,
    snapshot: data.snapshot || null,
    ipAddress: data.ipAddress || null,
    userAgent: data.userAgent || null,
    createdAt: new Date(),
  });
}

// REGISTER WORKER EVENT LISTENERS
const MUTATION_EVENTS = [
  // Workspace mutations
  "workspace.created",
  "workspace.updated",
  "workspace.deleted",
  "workspace.member_invited",
  "workspace.member_joined",
  "workspace.member_removed",
  "workspace.member_updated",
  "workspace.member_invited_cancelled",

  // Project mutations
  "project.created",
  "project.updated",
  "project.deleted",
  "project.archived",
  "project.unarchived",
  "project.member_added",
  "project.member_removed",
  "project.member_role_changed",

  // Column mutations
  "column.created",
  "column.updated",
  "column.deleted",
  "column.reordered",

  // Sprint mutations
  "sprintCreated",
  "sprintUpdated",
  "sprintDeleted",

  // Task mutations
  "task.created",
  "task.deleted",
  "task.moved",
  "task.status_changed",
  "task.priority_changed",
  "task.unassigned",
  "task.assignee_changed",
  "task.due_date_changed",
  "task.title_changed",
  "task.estimated_time_changed",
  "task.progress_changed",
  "task.parent_changed",
  "task.sprint_changed",
  "task.label_assigned",
  "task.label_unassigned",
  "task.label_created",
  "task.label_deleted",

  // Label mutations
  "label.created",
  "label.updated",
  "label.deleted",

  // Time-log monitoring mutations
  "time_log_policy.created",
  "time_log_policy.updated",
  "time_log_ignore.created",
  "time_log_ignore.ended",
  "time_log_ignore.removed",
  "time_log_recompute.queued",
];

for (const eventName of MUTATION_EVENTS) {
  subscribeToEvent<any>(eventName, async (data) => {
    await logSystemEvent(eventName, data);
  });
}

// HONO ROUTER FOR AUDIT LOGS
const auditLogRouter = new Hono<{
  Variables: {
    userId: string;
    workspaceId: string;
  };
}>();

auditLogRouter.get(
  "/:workspaceId/audit-logs",
  describeRoute({
    operationId: "getWorkspaceAuditLogs",
    tags: ["Audit Logs"],
    description: "Get workspace audit logs (Admin/Owner only)",
    responses: {
      200: {
        description: "List of audit logs with pagination details",
        content: {
          "application/json": {
            schema: resolver(v.any()),
          },
        },
      },
    },
  }),
  validator(
    "query",
    v.object({
      page: v.optional(v.string(), "1"),
      limit: v.optional(v.string(), "50"),
      projectId: v.optional(v.string()),
      entityType: v.optional(v.string()),
      action: v.optional(v.string()),
      userId: v.optional(v.string()),
      search: v.optional(v.string()),
    }),
  ),
  workspaceAccess.fromParam("workspaceId"),
  async (c) => {
    const userId = c.get("userId");
    const workspaceId = c.get("workspaceId");

    // 1. Authorize role: only owner or admin
    const [member] = await db
      .select({ role: workspaceUserTable.role })
      .from(workspaceUserTable)
      .where(
        and(
          eq(workspaceUserTable.userId, userId),
          eq(workspaceUserTable.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (!member || (member.role !== "owner" && member.role !== "admin")) {
      throw new HTTPException(403, {
        message:
          "Chỉ quản trị viên hoặc chủ sở hữu mới có quyền truy cập nhật ký hoạt động",
      });
    }

    // 2. Parse query parameters
    const {
      page: pageStr,
      limit: limitStr,
      projectId,
      entityType,
      action,
      userId: filterUserId,
      search,
    } = c.req.valid("query");

    const page = Math.max(1, Number.parseInt(pageStr, 10));
    const limit = Math.max(1, Math.min(100, Number.parseInt(limitStr, 10)));
    const offset = (page - 1) * limit;

    // 3. Build query conditions
    const conditions = [eq(auditLogTable.workspaceId, workspaceId)];

    if (projectId) {
      conditions.push(eq(auditLogTable.projectId, projectId));
    }
    if (entityType) {
      conditions.push(eq(auditLogTable.entityType, entityType));
    }
    if (action) {
      if (action === "create") {
        conditions.push(
          sql`(${auditLogTable.action} ILIKE '%created%' OR ${auditLogTable.action} ILIKE '%invited%' OR ${auditLogTable.action} ILIKE '%joined%')`,
        );
      } else if (action === "delete") {
        conditions.push(
          sql`(${auditLogTable.action} ILIKE '%deleted%' OR ${auditLogTable.action} ILIKE '%removed%' OR ${auditLogTable.action} ILIKE '%archived%')`,
        );
      } else if (action === "update") {
        conditions.push(
          sql`(${auditLogTable.action} ILIKE '%updated%' OR ${auditLogTable.action} ILIKE '%moved%' OR ${auditLogTable.action} ILIKE '%changed%' OR ${auditLogTable.action} ILIKE '%unassigned%' OR ${auditLogTable.action} ILIKE '%reordered%' OR ${auditLogTable.action} ILIKE '%logged%')`,
        );
      } else {
        conditions.push(eq(auditLogTable.action, action));
      }
    }
    if (filterUserId) {
      conditions.push(eq(auditLogTable.userId, filterUserId));
    }

    if (search) {
      const searchPattern = `%${search}%`;
      conditions.push(
        sql`(${auditLogTable.userName} ILIKE ${searchPattern} OR ${auditLogTable.userEmail} ILIKE ${searchPattern} OR ${auditLogTable.entityName} ILIKE ${searchPattern} OR ${auditLogTable.projectName} ILIKE ${searchPattern})`,
      );
    }

    // 4. Query total count and records
    const whereClause = and(...conditions);

    const [countResult] = await db
      .select({ count: sql<number>`count(*)` })
      .from(auditLogTable)
      .where(whereClause);

    const total = countResult?.count ?? 0;

    const data = await db
      .select()
      .from(auditLogTable)
      .where(whereClause)
      .orderBy(desc(auditLogTable.createdAt))
      .limit(limit)
      .offset(offset);

    return c.json({
      data,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    });
  },
);

export default auditLogRouter;
