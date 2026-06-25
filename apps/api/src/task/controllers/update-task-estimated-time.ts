import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { taskTable } from "../../database/schema";
import { publishEvent } from "../../events";

async function updateTaskEstimatedTime({
  id,
  estimatedTime,
  currentUserId,
}: {
  id: string;
  estimatedTime: number | null;
  currentUserId: string;
}) {
  const existingTask = await db.query.taskTable.findFirst({
    where: eq(taskTable.id, id),
  });

  if (!existingTask) {
    throw new HTTPException(404, { message: "Task not found" });
  }

  const [updatedTask] = await db
    .update(taskTable)
    .set({ estimatedTime: estimatedTime ?? null })
    .where(eq(taskTable.id, id))
    .returning();

  if (!updatedTask) {
    throw new HTTPException(500, {
      message: "Failed to update estimated time",
    });
  }

  await publishEvent("task.estimated_time_changed", {
    taskId: updatedTask.id,
    projectId: updatedTask.projectId,
    userId: currentUserId,
    oldEstimatedTime: existingTask.estimatedTime,
    newEstimatedTime: estimatedTime,
    type: "estimated_time_changed",
  });

  return updatedTask;
}

export default updateTaskEstimatedTime;
