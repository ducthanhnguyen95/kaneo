import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { taskTable } from "../../database/schema";
import { assertProjectParticipant } from "../../utils/project-participant";

async function updateTaskReporter({
  id,
  reporterId,
}: {
  id: string;
  reporterId: string;
}) {
  const existingTask = await db.query.taskTable.findFirst({
    where: eq(taskTable.id, id),
  });

  if (!existingTask) {
    throw new HTTPException(404, { message: "Task not found" });
  }

  const nextReporterId = reporterId || null;
  await assertProjectParticipant(
    existingTask.projectId,
    nextReporterId,
    "Reporter",
  );
  if (existingTask.reporterId === nextReporterId) return existingTask;

  const [updatedTask] = await db
    .update(taskTable)
    .set({ reporterId: nextReporterId })
    .where(eq(taskTable.id, id))
    .returning();

  if (!updatedTask) {
    throw new HTTPException(500, {
      message: "Failed to update task reporter",
    });
  }

  return updatedTask;
}

export default updateTaskReporter;
