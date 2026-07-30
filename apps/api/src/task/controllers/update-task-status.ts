import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { taskTable } from "../../database/schema";
import { publishEvent } from "../../events";
import {
  resolveStoredTaskStatusName,
  resolveTaskStatus,
  taskStatusesEqual,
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

  const resolvedStatus = await resolveTaskStatus(
    status,
    existingTask.projectId,
    existingTask.type,
  );
  const oldStatusName = await resolveStoredTaskStatusName(
    existingTask.status,
    existingTask.statusId,
  );

  const [updatedTask] = await db
    .update(taskTable)
    .set({
      status: resolvedStatus.name,
      statusId: resolvedStatus.id,
      columnId: null,
    })
    .where(eq(taskTable.id, id))
    .returning();

  if (!updatedTask) {
    throw new HTTPException(500, {
      message: "Failed to update task status",
    });
  }

  if (!taskStatusesEqual(oldStatusName, resolvedStatus.name)) {
    await publishEvent("task.status_changed", {
      taskId: updatedTask.id,
      projectId: updatedTask.projectId,
      userId: currentUserId,
      oldStatus: oldStatusName,
      newStatus: resolvedStatus.name,
      title: updatedTask.title,
      assigneeId: updatedTask.userId,
      type: "status_changed",
    });

    await publishEvent("task-relation.refresh", {
      projectId: updatedTask.projectId,
      userId: currentUserId,
    });
  }

  return updatedTask;
}

export default updateTaskStatus;
