import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import {
  sprintTable,
  taskTable,
  workflowStatusTable,
} from "../../database/schema";
import { publishEvent } from "../../events";
import {
  assertValidTaskStatus,
  VIRTUAL_STATUSES,
} from "../validate-task-fields";

async function updateTaskSprint({
  id,
  sprintId,
  currentUserId,
}: {
  id: string;
  sprintId: string | null;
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

  if (sprintId) {
    const sprint = await db.query.sprintTable.findFirst({
      where: eq(sprintTable.id, sprintId),
    });
    if (!sprint || sprint.projectId !== existingTask.projectId) {
      throw new HTTPException(400, {
        message: "Sprint does not exist or belongs to another project",
      });
    }
  }

  const updates: Partial<typeof taskTable.$inferInsert> = {
    sprintId,
  };

  const oldStatus = existingTask.status;
  let newStatus = oldStatus;

  if (sprintId) {
    // Khi gán từ Backlog vào Sprint: Tự động đổi trạng thái từ planned sang to-do
    if (oldStatus === "planned") {
      const resolvedStatusId = await assertValidTaskStatus(
        "to-do",
        existingTask.projectId,
        existingTask.type,
      );
      const isVirtual = VIRTUAL_STATUSES.includes(resolvedStatusId as any);
      const statusDbId = isVirtual ? null : resolvedStatusId;

      let statusName = "to-do";
      if (!isVirtual) {
        const statusRow = await db.query.workflowStatusTable.findFirst({
          where: eq(workflowStatusTable.id, resolvedStatusId),
        });
        if (statusRow) {
          statusName = statusRow.name;
        }
      }

      newStatus = statusName;
      updates.status = statusName;
      updates.statusId = statusDbId;
      updates.columnId = null;
    }
  } else {
    // Khi gỡ khỏi Sprint về Backlog: Tự động đổi trạng thái về planned
    newStatus = "planned";
    updates.status = "planned";
    updates.statusId = null;
    updates.columnId = null;
  }

  const [updatedTask] = await db
    .update(taskTable)
    .set(updates)
    .where(eq(taskTable.id, id))
    .returning();

  if (!updatedTask) {
    throw new HTTPException(500, {
      message: "Failed to update task sprint",
    });
  }

  if (oldStatus !== newStatus) {
    await publishEvent("task.status_changed", {
      taskId: updatedTask.id,
      projectId: updatedTask.projectId,
      userId: currentUserId,
      oldStatus,
      newStatus,
      title: updatedTask.title,
      assigneeId: updatedTask.userId,
      type: "status_changed",
    });
  }

  await publishEvent("task-relation.refresh", {
    projectId: updatedTask.projectId,
    userId: currentUserId,
  });

  return updatedTask;
}

export default updateTaskSprint;
