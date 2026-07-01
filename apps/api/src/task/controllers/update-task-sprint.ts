import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { columnTable, sprintTable, taskTable } from "../../database/schema";
import { publishEvent } from "../../events";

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
      newStatus = "to-do";
      updates.status = "to-do";
      const column = await db.query.columnTable.findFirst({
        where: and(
          eq(columnTable.projectId, existingTask.projectId),
          eq(columnTable.slug, "to-do"),
        ),
      });
      updates.columnId = column?.id ?? null;
    }
  } else {
    // Khi gỡ khỏi Sprint về Backlog: Tự động đổi trạng thái về planned
    newStatus = "planned";
    updates.status = "planned";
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
