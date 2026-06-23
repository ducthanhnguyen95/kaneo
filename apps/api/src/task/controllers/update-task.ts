import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { columnTable, taskTable } from "../../database/schema";
import { publishEvent } from "../../events";
import {
  assertValidTaskHierarchy,
  assertValidTaskStatus,
  type TaskType,
} from "../validate-task-fields";

async function updateTask(
  id: string,
  title: string,
  status: string,
  startDate: Date | undefined,
  dueDate: Date | undefined,
  projectId: string,
  description: string,
  priority: string,
  position: number,
  userId?: string,
  currentUserId?: string,
  type?: string,
  parentId?: string | null,
) {
  const existingTask = await db.query.taskTable.findFirst({
    where: eq(taskTable.id, id),
  });

  if (!existingTask) {
    throw new HTTPException(404, {
      message: "Task not found",
    });
  }

  await assertValidTaskStatus(status, projectId);

  if (type !== undefined) {
    await assertValidTaskHierarchy(type, parentId);
  }

  const column = await db.query.columnTable.findFirst({
    where: and(
      eq(columnTable.projectId, projectId),
      eq(columnTable.slug, status),
    ),
  });

  const [updatedTask] = await db
    .update(taskTable)
    .set({
      title,
      status,
      columnId: column?.id ?? null,
      startDate: startDate || null,
      dueDate: dueDate || null,
      projectId,
      description,
      priority,
      position,
      userId: userId || null,
      ...(type !== undefined ? { type } : {}),
      ...(parentId !== undefined ? { parentId: parentId || null } : {}),
    })
    .where(eq(taskTable.id, id))
    .returning();

  if (!updatedTask) {
    throw new HTTPException(500, {
      message: "Failed to update task",
    });
  }

  if (existingTask.status !== status) {
    await publishEvent("task.status_changed", {
      taskId: updatedTask.id,
      projectId: updatedTask.projectId,
      userId: currentUserId,
      oldStatus: existingTask.status,
      newStatus: status,
      title: updatedTask.title,
      assigneeId: updatedTask.userId,
      type: "status_changed",
    });

    await publishEvent("task-relation.refresh", {
      projectId: updatedTask.projectId,
      userId: currentUserId,
    });
  }

  const changes: Record<string, { oldValue: string; newValue: string }> = {};

  if (existingTask.title !== updatedTask.title) {
    changes.title = {
      oldValue: existingTask.title || "",
      newValue: updatedTask.title || "",
    };
  }
  if ((existingTask.description || "") !== (updatedTask.description || "")) {
    changes.description = {
      oldValue: existingTask.description || "",
      newValue: updatedTask.description || "",
    };
  }
  if ((existingTask.priority || "") !== (updatedTask.priority || "")) {
    changes.priority = {
      oldValue: existingTask.priority || "",
      newValue: updatedTask.priority || "",
    };
  }
  const oldStartDate = existingTask.startDate
    ? new Date(existingTask.startDate).toLocaleDateString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
      })
    : "";
  const newStartDate = updatedTask.startDate
    ? new Date(updatedTask.startDate).toLocaleDateString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
      })
    : "";
  if (oldStartDate !== newStartDate) {
    changes.startDate = { oldValue: oldStartDate, newValue: newStartDate };
  }

  const oldDueDate = existingTask.dueDate
    ? new Date(existingTask.dueDate).toLocaleDateString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
      })
    : "";
  const newDueDate = updatedTask.dueDate
    ? new Date(updatedTask.dueDate).toLocaleDateString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
      })
    : "";
  if (oldDueDate !== newDueDate) {
    changes.dueDate = { oldValue: oldDueDate, newValue: newDueDate };
  }

  await publishEvent("task.updated", {
    taskId: updatedTask.id,
    projectId: updatedTask.projectId,
    title: updatedTask.title,
    status: updatedTask.status,
    userId: currentUserId,
    changes: Object.keys(changes).length > 0 ? changes : undefined,
  });

  return {
    ...updatedTask,
    type: updatedTask.type as TaskType,
  };
}

export default updateTask;
