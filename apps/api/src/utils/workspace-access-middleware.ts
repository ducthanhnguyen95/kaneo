import { eq } from "drizzle-orm";
import type { Context, Next } from "hono";
import { HTTPException } from "hono/http-exception";
import db, { schema } from "../database";
import { type ProjectPermission, requireProjectAccess } from "./project-access";
import { validateWorkspaceAccess } from "./validate-workspace-access";

type WorkspaceIdSource =
  | { type: "query"; key: string }
  | { type: "body"; key: string }
  | { type: "param"; key: string }
  | {
      type: "lookup";
      resource:
        | "project"
        | "task"
        | "label"
        | "timeEntry"
        | "activity"
        | "comment"
        | "column"
        | "workflowRule"
        | "sprint";
      idKey: string;
    };

type WorkspaceAccessMiddlewareConfig = {
  sources: WorkspaceIdSource[];
  projectPermission?: ProjectPermission;
};

type ResolvedResourceScope = {
  workspaceId: string;
  projectId: string | null;
};

async function readJsonObjectBody(
  c: Context,
): Promise<Record<string, unknown>> {
  const raw = (await c.req.json().catch(() => ({}))) || {};
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {};
  }
  return raw as Record<string, unknown>;
}

export function workspaceAccessMiddleware(
  config: WorkspaceAccessMiddlewareConfig,
) {
  return async (c: Context, next: Next) => {
    if (c.get("isSystemBot")) {
      return next();
    }

    const userId = c.get("userId");

    if (!userId) {
      throw new HTTPException(401, { message: "Unauthorized" });
    }

    let workspaceId: string | null = null;
    const projectIds = new Set<string>();
    let requestedWorkspaceId: string | null = null;

    for (const source of config.sources) {
      let directWorkspaceId: string | null = null;

      if (source.type === "query") {
        directWorkspaceId = c.req.query(source.key) || null;
      } else if (source.type === "body") {
        const body = await readJsonObjectBody(c);
        directWorkspaceId =
          typeof body[source.key] === "string"
            ? (body[source.key] as string)
            : null;
      } else if (source.type === "param") {
        directWorkspaceId = c.req.param(source.key) || null;
      } else if (source.type === "lookup") {
        const body = await readJsonObjectBody(c);
        const idFromBody =
          typeof body[source.idKey] === "string"
            ? (body[source.idKey] as string)
            : null;
        const idParam = c.req.param(source.idKey);
        const idQuery = c.req.query(source.idKey);
        const id = idParam || idQuery || idFromBody;
        if (typeof id === "string" && id) {
          const scope = await lookupResourceScope(source.resource, id);
          if (scope) {
            if (
              (requestedWorkspaceId &&
                requestedWorkspaceId !== scope.workspaceId) ||
              (workspaceId && workspaceId !== scope.workspaceId)
            ) {
              throw new HTTPException(403, {
                message: "Resource does not belong to this workspace",
              });
            }
            workspaceId = scope.workspaceId;
            if (scope.projectId) {
              projectIds.add(scope.projectId);
            }
          }
        }
      }

      if (directWorkspaceId) {
        if (
          (requestedWorkspaceId &&
            requestedWorkspaceId !== directWorkspaceId) ||
          (workspaceId && workspaceId !== directWorkspaceId)
        ) {
          throw new HTTPException(403, {
            message: "Resource does not belong to this workspace",
          });
        }
        requestedWorkspaceId = directWorkspaceId;
        workspaceId ??= directWorkspaceId;
      }
    }

    if (!workspaceId) {
      throw new HTTPException(400, {
        message: "Workspace ID could not be determined",
      });
    }

    const apiKey = c.get("apiKey");
    const apiKeyId = apiKey?.id;

    await validateWorkspaceAccess(userId, workspaceId, apiKeyId);

    for (const projectId of projectIds) {
      await requireProjectAccess(
        userId,
        projectId,
        config.projectPermission ?? "view",
      );
    }

    c.set("workspaceId", workspaceId);

    return next();
  };
}

async function lookupResourceScope(
  resource:
    | "project"
    | "task"
    | "label"
    | "timeEntry"
    | "activity"
    | "comment"
    | "column"
    | "workflowRule"
    | "sprint",
  id: string,
): Promise<ResolvedResourceScope | null> {
  try {
    switch (resource) {
      case "project": {
        const [project] = await db
          .select({
            workspaceId: schema.projectTable.workspaceId,
            projectId: schema.projectTable.id,
          })
          .from(schema.projectTable)
          .where(eq(schema.projectTable.id, id))
          .limit(1);
        return project ?? null;
      }

      case "task": {
        const [task] = await db
          .select({
            workspaceId: schema.projectTable.workspaceId,
            projectId: schema.projectTable.id,
          })
          .from(schema.taskTable)
          .innerJoin(
            schema.projectTable,
            eq(schema.taskTable.projectId, schema.projectTable.id),
          )
          .where(eq(schema.taskTable.id, id))
          .limit(1);
        return task ?? null;
      }

      case "label": {
        const [label] = await db
          .select({
            workspaceId: schema.labelTable.workspaceId,
            projectWorkspaceId: schema.projectTable.workspaceId,
            projectId: schema.taskTable.projectId,
          })
          .from(schema.labelTable)
          .leftJoin(
            schema.taskTable,
            eq(schema.labelTable.taskId, schema.taskTable.id),
          )
          .leftJoin(
            schema.projectTable,
            eq(schema.taskTable.projectId, schema.projectTable.id),
          )
          .where(eq(schema.labelTable.id, id))
          .limit(1);
        const workspaceId = label?.workspaceId ?? label?.projectWorkspaceId;
        return workspaceId
          ? { workspaceId, projectId: label?.projectId ?? null }
          : null;
      }

      case "timeEntry": {
        const [timeEntry] = await db
          .select({
            workspaceId: schema.projectTable.workspaceId,
            projectId: schema.projectTable.id,
          })
          .from(schema.timeEntryTable)
          .innerJoin(
            schema.taskTable,
            eq(schema.timeEntryTable.taskId, schema.taskTable.id),
          )
          .innerJoin(
            schema.projectTable,
            eq(schema.taskTable.projectId, schema.projectTable.id),
          )
          .where(eq(schema.timeEntryTable.id, id))
          .limit(1);
        return timeEntry ?? null;
      }

      case "activity": {
        const [activity] = await db
          .select({
            workspaceId: schema.projectTable.workspaceId,
            projectId: schema.projectTable.id,
          })
          .from(schema.activityTable)
          .innerJoin(
            schema.taskTable,
            eq(schema.activityTable.taskId, schema.taskTable.id),
          )
          .innerJoin(
            schema.projectTable,
            eq(schema.taskTable.projectId, schema.projectTable.id),
          )
          .where(eq(schema.activityTable.id, id))
          .limit(1);
        return activity ?? null;
      }

      case "comment": {
        const [comment] = await db
          .select({
            workspaceId: schema.projectTable.workspaceId,
            projectId: schema.projectTable.id,
          })
          .from(schema.commentTable)
          .innerJoin(
            schema.taskTable,
            eq(schema.commentTable.taskId, schema.taskTable.id),
          )
          .innerJoin(
            schema.projectTable,
            eq(schema.taskTable.projectId, schema.projectTable.id),
          )
          .where(eq(schema.commentTable.id, id))
          .limit(1);
        return comment ?? null;
      }

      case "column": {
        const [column] = await db
          .select({
            workspaceId: schema.projectTable.workspaceId,
            projectId: schema.projectTable.id,
          })
          .from(schema.columnTable)
          .innerJoin(
            schema.projectTable,
            eq(schema.columnTable.projectId, schema.projectTable.id),
          )
          .where(eq(schema.columnTable.id, id))
          .limit(1);
        return column ?? null;
      }

      case "workflowRule": {
        const [workflowRule] = await db
          .select({
            workspaceId: schema.projectTable.workspaceId,
            projectId: schema.projectTable.id,
          })
          .from(schema.workflowRuleTable)
          .innerJoin(
            schema.projectTable,
            eq(schema.workflowRuleTable.projectId, schema.projectTable.id),
          )
          .where(eq(schema.workflowRuleTable.id, id))
          .limit(1);
        return workflowRule ?? null;
      }

      case "sprint": {
        const [sprint] = await db
          .select({
            workspaceId: schema.projectTable.workspaceId,
            projectId: schema.projectTable.id,
          })
          .from(schema.sprintTable)
          .innerJoin(
            schema.projectTable,
            eq(schema.sprintTable.projectId, schema.projectTable.id),
          )
          .where(eq(schema.sprintTable.id, id))
          .limit(1);
        return sprint ?? null;
      }

      default:
        return null;
    }
  } catch (error) {
    console.error(`Error looking up access scope for ${resource}:`, error);
    return null;
  }
}

export const workspaceAccess = {
  fromQuery: (key = "workspaceId") =>
    workspaceAccessMiddleware({ sources: [{ type: "query", key }] }),

  fromBody: (key = "workspaceId") =>
    workspaceAccessMiddleware({ sources: [{ type: "body", key }] }),

  fromParam: (key = "workspaceId") =>
    workspaceAccessMiddleware({ sources: [{ type: "param", key }] }),

  fromProject: (idKey = "id", projectPermission: ProjectPermission = "view") =>
    workspaceAccessMiddleware({
      sources: [
        { type: "query", key: "workspaceId" },
        { type: "lookup", resource: "project", idKey },
      ],
      projectPermission,
    }),

  fromTask: (idKey = "id", projectPermission: ProjectPermission = "view") =>
    workspaceAccessMiddleware({
      sources: [
        { type: "lookup", resource: "task", idKey },
        { type: "query", key: "workspaceId" },
      ],
      projectPermission,
    }),

  fromTaskId: (
    idKey = "taskId",
    projectPermission: ProjectPermission = "view",
  ) =>
    workspaceAccessMiddleware({
      sources: [
        { type: "lookup", resource: "task", idKey },
        { type: "query", key: "workspaceId" },
      ],
      projectPermission,
    }),

  fromLabel: (idKey = "id") =>
    workspaceAccessMiddleware({
      sources: [
        { type: "lookup", resource: "label", idKey },
        { type: "query", key: "workspaceId" },
      ],
    }),

  fromLabelAndTask: (labelIdKey = "id", taskIdKey = "taskId") =>
    workspaceAccessMiddleware({
      sources: [
        { type: "lookup", resource: "label", idKey: labelIdKey },
        { type: "lookup", resource: "task", idKey: taskIdKey },
      ],
    }),

  fromBodyWithOptionalTask: (
    workspaceIdKey = "workspaceId",
    taskIdKey = "taskId",
  ) =>
    workspaceAccessMiddleware({
      sources: [
        { type: "body", key: workspaceIdKey },
        { type: "lookup", resource: "task", idKey: taskIdKey },
      ],
    }),

  fromTimeEntry: (
    idKey = "id",
    projectPermission: ProjectPermission = "view",
  ) =>
    workspaceAccessMiddleware({
      sources: [
        { type: "lookup", resource: "timeEntry", idKey },
        { type: "query", key: "workspaceId" },
      ],
      projectPermission,
    }),

  fromActivity: (idKey = "id", projectPermission: ProjectPermission = "view") =>
    workspaceAccessMiddleware({
      sources: [
        { type: "lookup", resource: "activity", idKey },
        { type: "query", key: "workspaceId" },
      ],
      projectPermission,
    }),

  fromComment: (idKey = "id", projectPermission: ProjectPermission = "view") =>
    workspaceAccessMiddleware({
      sources: [
        { type: "lookup", resource: "comment", idKey },
        { type: "query", key: "workspaceId" },
      ],
      projectPermission,
    }),

  fromColumn: (idKey = "id", projectPermission: ProjectPermission = "view") =>
    workspaceAccessMiddleware({
      sources: [
        { type: "lookup", resource: "column", idKey },
        { type: "query", key: "workspaceId" },
      ],
      projectPermission,
    }),

  fromWorkflowRule: (
    idKey = "id",
    projectPermission: ProjectPermission = "view",
  ) =>
    workspaceAccessMiddleware({
      sources: [
        { type: "lookup", resource: "workflowRule", idKey },
        { type: "query", key: "workspaceId" },
      ],
      projectPermission,
    }),

  fromSprint: (idKey = "id", projectPermission: ProjectPermission = "view") =>
    workspaceAccessMiddleware({
      sources: [
        { type: "lookup", resource: "sprint", idKey },
        { type: "query", key: "workspaceId" },
      ],
      projectPermission,
    }),
};
