import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import * as v from "valibot";
import db from "../database";
import {
  projectTable,
  sprintTable,
  taskTable,
  workflowStatusTable,
} from "../database/schema";

// Title is a required field: reject empty or whitespace-only values and
// normalize by trimming so callers always persist a meaningful title.
export const taskTitleSchema = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1, "Title is required"),
);

export const VALID_TASK_TYPES = [
  "epic",
  "story",
  "task",
  "subtask",
  "bug",
  "change_request",
  "uat_bug",
  "other",
] as const;

export type TaskType = (typeof VALID_TASK_TYPES)[number];

export function assertValidTaskDates(
  startDate: Date | null | undefined,
  dueDate: Date | null | undefined,
): void {
  if (startDate && Number.isNaN(startDate.getTime())) {
    throw new HTTPException(400, { message: "Invalid start date" });
  }
  if (dueDate && Number.isNaN(dueDate.getTime())) {
    throw new HTTPException(400, { message: "Invalid due date" });
  }
  if (startDate && dueDate && startDate.getTime() > dueDate.getTime()) {
    throw new HTTPException(400, {
      message: "Due date must be on or after the start date",
    });
  }
}

export const VALID_PRIORITIES = [
  "no-priority",
  "low",
  "medium",
  "high",
  "urgent",
] as const;

export const VIRTUAL_STATUSES = ["planned", "archived"] as const;

export function normalizeStatusString(str: string): string {
  return str
    .trim()
    .toLowerCase()
    .replace(/[-_\s]+/g, "");
}

export function assertValidPriority(priority: string): void {
  if (!(VALID_PRIORITIES as readonly string[]).includes(priority)) {
    throw new HTTPException(400, {
      message: `Invalid priority "${priority}". Valid values: ${VALID_PRIORITIES.join(", ")}`,
    });
  }
}

export async function getValidTaskStatuses(
  projectId: string,
  type?: string,
): Promise<string[]> {
  const [project] = await db
    .select()
    .from(projectTable)
    .where(eq(projectTable.id, projectId))
    .limit(1);

  if (!project) return [...VIRTUAL_STATUSES];

  let statuses = [];
  if (project.applyWorkflowScheme) {
    statuses = await db
      .select({ name: workflowStatusTable.name })
      .from(workflowStatusTable)
      .where(
        and(
          eq(workflowStatusTable.scope, "workspace"),
          eq(workflowStatusTable.workspaceId, project.workspaceId),
          type ? eq(workflowStatusTable.type, type) : undefined,
        ),
      );
  } else {
    statuses = await db
      .select({ name: workflowStatusTable.name })
      .from(workflowStatusTable)
      .where(
        and(
          eq(workflowStatusTable.scope, "project"),
          eq(workflowStatusTable.projectId, projectId),
          type ? eq(workflowStatusTable.type, type) : undefined,
        ),
      );
  }

  const names = Array.from(new Set(statuses.map((s) => s.name)));
  return [...names, ...VIRTUAL_STATUSES];
}

export async function assertValidTaskStatus(
  status: string,
  projectId: string,
  type?: string,
): Promise<string> {
  const [project] = await db
    .select()
    .from(projectTable)
    .where(eq(projectTable.id, projectId))
    .limit(1);

  if (!project) {
    throw new HTTPException(404, { message: "Project not found" });
  }

  let statuses = [];
  if (project.applyWorkflowScheme) {
    statuses = await db
      .select()
      .from(workflowStatusTable)
      .where(
        and(
          eq(workflowStatusTable.scope, "workspace"),
          eq(workflowStatusTable.workspaceId, project.workspaceId),
          type ? eq(workflowStatusTable.type, type) : undefined,
        ),
      );
  } else {
    statuses = await db
      .select()
      .from(workflowStatusTable)
      .where(
        and(
          eq(workflowStatusTable.scope, "project"),
          eq(workflowStatusTable.projectId, projectId),
          type ? eq(workflowStatusTable.type, type) : undefined,
        ),
      );
  }

  const found = statuses.find(
    (s) =>
      s.id === status ||
      normalizeStatusString(s.name) === normalizeStatusString(status),
  );

  if (!found) {
    if ((VIRTUAL_STATUSES as readonly string[]).includes(status)) {
      return status;
    }
    throw new HTTPException(400, {
      message: `Invalid status "${status}". Valid statuses for this project: ${statuses.map((s) => s.name).join(", ")}`,
    });
  }

  return found.id;
}

export type ResolvedTaskStatus = {
  id: string | null;
  name: string;
  isVirtual: boolean;
};

/**
 * Resolve every accepted status input (workflow status id, legacy slug, or
 * display name) to the canonical representation persisted on a task and sent
 * to integrations.
 */
export async function resolveTaskStatus(
  status: string,
  projectId: string,
  type?: string,
): Promise<ResolvedTaskStatus> {
  const resolvedStatusId = await assertValidTaskStatus(status, projectId, type);
  const isVirtual = (VIRTUAL_STATUSES as readonly string[]).includes(
    resolvedStatusId,
  );

  if (isVirtual) {
    return {
      id: null,
      name: resolvedStatusId,
      isVirtual: true,
    };
  }

  const statusRow = await db.query.workflowStatusTable.findFirst({
    where: eq(workflowStatusTable.id, resolvedStatusId),
    columns: { name: true },
  });

  if (!statusRow) {
    throw new HTTPException(400, {
      message: `Workflow status "${status}" no longer exists`,
    });
  }

  return {
    id: resolvedStatusId,
    name: statusRow.name,
    isVirtual: false,
  };
}

/**
 * Existing tasks created before the workflow-status migration can still keep a
 * legacy slug in task.status. Prefer the referenced workflow status name so
 * comparisons and emitted events do not report a false status change.
 */
export async function resolveStoredTaskStatusName(
  status: string,
  statusId: string | null,
): Promise<string> {
  if (!statusId) {
    return status;
  }

  const statusRow = await db.query.workflowStatusTable.findFirst({
    where: eq(workflowStatusTable.id, statusId),
    columns: { name: true },
  });
  return statusRow?.name ?? status;
}

export function taskStatusesEqual(left: string, right: string): boolean {
  return normalizeStatusString(left) === normalizeStatusString(right);
}

/**
 * A sprint is a project-scoped resource. Keep the error deliberately stable so
 * callers cannot use task forms to discover whether a sprint from another
 * project exists.
 */
export async function assertValidTaskSprint(
  sprintId: string | undefined | null,
  projectId: string,
): Promise<void> {
  if (!sprintId) return;

  const [sprint] = await db
    .select({ projectId: sprintTable.projectId })
    .from(sprintTable)
    .where(eq(sprintTable.id, sprintId))
    .limit(1);

  if (!sprint || sprint.projectId !== projectId) {
    throw new HTTPException(400, {
      message: "Sprint does not exist or belongs to another project",
    });
  }
}

export function coerceStatus(
  status: string,
  validStatuses: string[],
): { status: string; warning?: string } {
  const normInput = normalizeStatusString(status);
  const matched = validStatuses.find(
    (vs) => normalizeStatusString(vs) === normInput,
  );
  if (matched) {
    return { status: matched };
  }
  if (validStatuses.includes(status)) {
    return { status };
  }
  return {
    status: "planned",
    warning: `Unknown status "${status}" mapped to "planned"`,
  };
}

export async function assertValidTaskHierarchy(
  type: string,
  parentId: string | undefined | null,
  projectId: string,
): Promise<void> {
  if (type === "epic" && parentId) {
    throw new HTTPException(400, {
      message: "Epic cannot have a parent task.",
    });
  }

  if (!parentId) return;

  const [parent] = await db
    .select({
      id: taskTable.id,
      type: taskTable.type,
      projectId: taskTable.projectId,
    })
    .from(taskTable)
    .where(eq(taskTable.id, parentId))
    .limit(1);

  if (!parent) {
    throw new HTTPException(400, { message: "Parent task not found." });
  }

  if (parent.projectId !== projectId) {
    throw new HTTPException(400, {
      message: "Parent task must belong to the same project.",
    });
  }

  if (type === "story" && parent.type !== "epic") {
    throw new HTTPException(400, {
      message: `Story must be under an Epic (found parent type: "${parent.type}").`,
    });
  }

  if (type === "task" && parent.type !== "story" && parent.type !== "epic") {
    throw new HTTPException(400, {
      message: `Task must be under a Story or Epic (found parent type: "${parent.type}").`,
    });
  }

  if (type === "bug" && parent.type !== "story" && parent.type !== "epic") {
    throw new HTTPException(400, {
      message: `Bug must be under a Story or Epic (found parent type: "${parent.type}").`,
    });
  }

  if (
    type === "change_request" &&
    parent.type !== "story" &&
    parent.type !== "epic"
  ) {
    throw new HTTPException(400, {
      message: `Change Request must be under a Story or Epic (found parent type: "${parent.type}").`,
    });
  }

  if (type === "uat_bug" && parent.type !== "story" && parent.type !== "epic") {
    throw new HTTPException(400, {
      message: `UAT Bug must be under a Story or Epic (found parent type: "${parent.type}").`,
    });
  }

  if (type === "other" && parent.type !== "story" && parent.type !== "epic") {
    throw new HTTPException(400, {
      message: `Other must be under a Story or Epic (found parent type: "${parent.type}").`,
    });
  }

  if (
    type === "subtask" &&
    parent.type !== "task" &&
    parent.type !== "subtask" &&
    parent.type !== "bug" &&
    parent.type !== "change_request" &&
    parent.type !== "uat_bug" &&
    parent.type !== "other"
  ) {
    throw new HTTPException(400, {
      message: `Subtask must be under a Task, Bug, Change Request, UAT Bug, Other, or another Subtask (found parent type: "${parent.type}").`,
    });
  }
}

export function coercePriority(priority: string): {
  priority: string;
  warning?: string;
} {
  if ((VALID_PRIORITIES as readonly string[]).includes(priority)) {
    return { priority };
  }
  return {
    priority: "no-priority",
    warning: `Unknown priority "${priority}" mapped to "no-priority"`,
  };
}
