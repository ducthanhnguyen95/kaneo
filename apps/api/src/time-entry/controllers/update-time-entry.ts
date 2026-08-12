import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { timeEntryTable } from "../../database/schema";
import { publishEvent } from "../../events";
import { resolveTimeEntryDuration } from "../../utils/time-entry-duration";

type UpdateTimeEntryParams = {
  timeEntryId: string;
  startTime: Date;
  endTime?: Date;
  description?: string;
};

async function updateTimeEntry(params: UpdateTimeEntryParams) {
  const { timeEntryId, startTime, endTime, description } = params;

  const [existingTimeEntry] = await db
    .select()
    .from(timeEntryTable)
    .where(eq(timeEntryTable.id, timeEntryId));

  if (!existingTimeEntry) {
    throw new HTTPException(404, {
      message: "Time entry not found",
    });
  }

  // Calculate duration if both startTime and endTime are provided
  let duration: number | null = null;
  if (endTime) {
    duration = resolveTimeEntryDuration({ startTime, endTime });
  }

  const [updatedTimeEntry] = await db
    .update(timeEntryTable)
    .set({
      startTime,
      endTime: endTime || null,
      duration,
      ...(description !== undefined && { description }),
    })
    .where(eq(timeEntryTable.id, timeEntryId))
    .returning();

  if (updatedTimeEntry) {
    await publishEvent("time-entry.updated", {
      timeEntryId: updatedTimeEntry.id,
      taskId: updatedTimeEntry.taskId,
      userId: updatedTimeEntry.userId,
      oldStartTime: existingTimeEntry.startTime,
      newStartTime: updatedTimeEntry.startTime,
    });
  }

  return updatedTimeEntry;
}

export default updateTimeEntry;
