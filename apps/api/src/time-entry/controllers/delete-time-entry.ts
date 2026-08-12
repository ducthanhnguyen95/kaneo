import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { timeEntryTable } from "../../database/schema";
import { publishEvent } from "../../events";

async function deleteTimeEntry(id: string) {
  const [existing] = await db
    .select({
      id: timeEntryTable.id,
      taskId: timeEntryTable.taskId,
      userId: timeEntryTable.userId,
      startTime: timeEntryTable.startTime,
    })
    .from(timeEntryTable)
    .where(eq(timeEntryTable.id, id));

  if (!existing) {
    throw new HTTPException(404, { message: "Time entry not found" });
  }

  await db.delete(timeEntryTable).where(eq(timeEntryTable.id, id));

  await publishEvent("time-entry.deleted", {
    timeEntryId: existing.id,
    taskId: existing.taskId,
    userId: existing.userId,
    startTime: existing.startTime,
  });

  return { id };
}

export default deleteTimeEntry;
