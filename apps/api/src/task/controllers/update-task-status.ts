import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { taskTable, workflowStatusTable } from "../../database/schema";
import { publishEvent } from "../../events";
import {
  assertValidTaskStatus,
  VIRTUAL_STATUSES,
} from "../validate-task-fields";

async function updateTaskStatus({
  id,
  status,
  currentUserId,
}: {
  id: string;
  status: string;
  currentUserId: string;
}) {
  const existingTask = await db.query.taskTable.findFirst({
    where: eq(taskTable.id, id),
  });

  if (!existingTask) {
    throw new HTTPException(404, {
      message: "Task not found",
    });
  }

  const resolvedStatusId = await assertValidTaskStatus(
    status,
    existingTask.projectId,
    existingTask.type,
  );

  const isVirtual = VIRTUAL_STATUSES.includes(resolvedStatusId as any);
  const statusDbId = isVirtual ? null : resolvedStatusId;

  let statusName = status;
  if (!isVirtual) {
    const statusRow = await db.query.workflowStatusTable.findFirst({
      where: eq(workflowStatusTable.id, resolvedStatusId),
    });
    if (statusRow) {
      statusName = statusRow.name;
    }
  }

  const [updatedTask] = await db
    .update(taskTable)
    .set({
      status: statusName,
      statusId: statusDbId,
      columnId: null,
    })
    .where(eq(taskTable.id, id))
    .returning();

  if (!updatedTask) {
    throw new HTTPException(500, {
      message: "Failed to update task status",
    });
  }

  await publishEvent("task.status_changed", {
    taskId: updatedTask.id,
    projectId: updatedTask.projectId,
    userId: currentUserId,
    oldStatus: existingTask.status,
    newStatus: statusName,
    title: updatedTask.title,
    assigneeId: updatedTask.userId,
    type: "status_changed",
  });

  await publishEvent("task-relation.refresh", {
    projectId: updatedTask.projectId,
    userId: currentUserId,
  });

  return updatedTask;
}

export default updateTaskStatus;
