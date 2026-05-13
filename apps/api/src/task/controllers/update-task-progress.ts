import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { taskTable } from "../../database/schema";
import { publishEvent } from "../../events";

async function updateTaskProgress({
  id,
  progress,
  currentUserId,
}: {
  id: string;
  progress: number;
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
    .set({ progress })
    .where(eq(taskTable.id, id))
    .returning();

  if (!updatedTask) {
    throw new HTTPException(500, { message: "Failed to update progress" });
  }

  await publishEvent("task.progress_changed", {
    taskId: updatedTask.id,
    userId: currentUserId,
    oldProgress: existingTask.progress,
    newProgress: progress,
    type: "progress_changed",
  });

  return updatedTask;
}

export default updateTaskProgress;
