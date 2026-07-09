import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { taskTable } from "../../database/schema";
import { publishEvent } from "../../events";
import getTask from "./get-task";

async function deleteTask(taskId: string, currentUserId: string) {
  const task = await getTask(taskId);

  const [softDeleted] = await db
    .update(taskTable)
    .set({ isDeleted: true, deletedAt: new Date() })
    .where(eq(taskTable.id, taskId))
    .returning()
    .execute();

  if (!softDeleted) {
    throw new HTTPException(404, {
      message: "Task not found",
    });
  }

  await publishEvent("task.deleted", {
    taskId: task.id,
    projectId: task.projectId,
    title: task.title,
    userId: currentUserId,
  });

  return task;
}

export default deleteTask;
