import type { InferSelectModel } from "drizzle-orm";
import { and, eq } from "drizzle-orm";
import db from "../../../database";
import {
  integrationTable,
  projectTable,
  taskTable,
  workflowStatusTable,
} from "../../../database/schema";
import {
  assertValidTaskStatus,
  VIRTUAL_STATUSES,
} from "../../../task/validate-task-fields";

export type TaskRow = InferSelectModel<typeof taskTable>;

export type UpdateTaskStatusResult =
  | { applied: false }
  | { applied: true; before: TaskRow; after: TaskRow };

const NON_COLUMN_STATUSES = new Set(["planned", "archived"]);

export async function findTaskByNumber(projectId: string, taskNumber: number) {
  return db.query.taskTable.findFirst({
    where: and(
      eq(taskTable.projectId, projectId),
      eq(taskTable.number, taskNumber),
    ),
  });
}

export async function findTaskById(taskId: string) {
  return db.query.taskTable.findFirst({
    where: eq(taskTable.id, taskId),
  });
}

export async function updateTaskStatus(
  taskId: string,
  newStatus: string,
): Promise<UpdateTaskStatusResult> {
  const task = await db.query.taskTable.findFirst({
    where: eq(taskTable.id, taskId),
  });

  if (!task) {
    return { applied: false };
  }

  const resolvedStatusId = await assertValidTaskStatus(
    newStatus,
    task.projectId,
    task.type,
  );
  const isVirtual = VIRTUAL_STATUSES.includes(resolvedStatusId as any);
  const statusDbId = isVirtual ? null : resolvedStatusId;

  let statusName = newStatus;
  if (!isVirtual) {
    const statusRow = await db.query.workflowStatusTable.findFirst({
      where: eq(workflowStatusTable.id, resolvedStatusId),
    });
    if (statusRow) {
      statusName = statusRow.name;
    }
  }

  await db
    .update(taskTable)
    .set({ status: statusName, statusId: statusDbId, columnId: null })
    .where(eq(taskTable.id, taskId));

  const after = await db.query.taskTable.findFirst({
    where: eq(taskTable.id, taskId),
  });

  if (!after) {
    return { applied: false };
  }

  return { applied: true, before: task, after };
}

export async function isTaskInFinalState(task: {
  projectId: string;
  type: string;
  statusId: string | null;
  status: string;
}): Promise<boolean> {
  let statusRow = null;
  if (task.statusId) {
    statusRow = await db.query.workflowStatusTable.findFirst({
      where: eq(workflowStatusTable.id, task.statusId),
    });
  } else {
    const [project] = await db
      .select()
      .from(projectTable)
      .where(eq(projectTable.id, task.projectId))
      .limit(1);

    if (project) {
      statusRow = await db.query.workflowStatusTable.findFirst({
        where: and(
          eq(workflowStatusTable.type, task.type),
          eq(workflowStatusTable.name, task.status),
          project.applyWorkflowScheme
            ? eq(workflowStatusTable.workspaceId, project.workspaceId)
            : eq(workflowStatusTable.projectId, task.projectId),
        ),
      });
    }
  }

  if (statusRow) {
    return statusRow.category === "done";
  }

  return task.status === "done" || task.status === "archived";
}

export async function getIntegrationWithProject(integrationId: string) {
  return db.query.integrationTable.findFirst({
    where: eq(integrationTable.id, integrationId),
    with: {
      project: true,
    },
  });
}

export async function findIntegrationByRepo(owner: string, repo: string) {
  const integrations = await findAllIntegrationsByRepo(owner, repo);
  return integrations[0] || null;
}

export async function findAllIntegrationsByRepo(owner: string, repo: string) {
  const integrations = await db.query.integrationTable.findMany({
    where: and(
      eq(integrationTable.type, "github"),
      eq(integrationTable.isActive, true),
    ),
    with: {
      project: true,
    },
  });

  return integrations.filter((integration) => {
    try {
      const config = JSON.parse(integration.config);
      return config.repositoryOwner === owner && config.repositoryName === repo;
    } catch {
      return false;
    }
  });
}
