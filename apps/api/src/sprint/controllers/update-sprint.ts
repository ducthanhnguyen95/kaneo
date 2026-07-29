import { and, eq, isNull } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { sprintTable } from "../../database/schema";
import { publishEvent } from "../../events";

import type { SprintDuration } from "../sprintDuration";

// BR-04 data constraints for the Edit Sprint modal.
const NAME_MAX_LENGTH = 255;
const GOAL_MAX_LENGTH = 500;

async function updateSprint(
  id: string,
  data: {
    name?: string;
    goal?: string | null;
    duration?: SprintDuration;
    startDate?: string | null;
    endDate?: string | null;
  },
  currentUserId: string,
) {
  const [existing] = await db
    .select()
    .from(sprintTable)
    .where(and(eq(sprintTable.id, id), isNull(sprintTable.deletedAt)))
    .limit(1);

  if (!existing) {
    throw new HTTPException(404, { message: "Sprint not found" });
  }

  if (existing.status === "completed") {
    throw new HTTPException(400, {
      message: "A completed sprint cannot be edited",
    });
  }

  if (existing.status === "active") {
    if (data.startDate !== undefined) {
      const existingTime = existing.startDate
        ? new Date(existing.startDate).getTime()
        : null;
      const inputTime = data.startDate
        ? new Date(data.startDate).getTime()
        : null;
      if (existingTime !== inputTime) {
        throw new HTTPException(400, {
          message: "Cannot update start date of an active sprint",
        });
      }
    }
    if (data.endDate !== undefined) {
      const existingTime = existing.endDate
        ? new Date(existing.endDate).getTime()
        : null;
      const inputTime = data.endDate ? new Date(data.endDate).getTime() : null;
      if (existingTime !== inputTime) {
        throw new HTTPException(400, {
          message: "Cannot update end date of an active sprint",
        });
      }
    }
    if (data.duration !== undefined && data.duration !== existing.duration) {
      throw new HTTPException(400, {
        message: "Cannot update duration of an active sprint",
      });
    }
  }

  const updates: Partial<typeof sprintTable.$inferInsert> = {};

  if (data.name !== undefined) {
    const trimmedName = data.name.trim();
    // BR-04 / AC-04: name is required and cannot be all whitespace.
    if (!trimmedName) {
      throw new HTTPException(400, {
        message: "Sprint name cannot be empty",
      });
    }
    if (trimmedName.length > NAME_MAX_LENGTH) {
      throw new HTTPException(400, {
        message: `Sprint name cannot exceed ${NAME_MAX_LENGTH} characters`,
      });
    }
    updates.name = trimmedName;
  }

  if (data.goal !== undefined) {
    const trimmedGoal = data.goal?.trim() || null;
    if (trimmedGoal && trimmedGoal.length > GOAL_MAX_LENGTH) {
      throw new HTTPException(400, {
        message: `Sprint goal cannot exceed ${GOAL_MAX_LENGTH} characters`,
      });
    }
    updates.goal = trimmedGoal;
  }

  if (data.duration !== undefined) {
    updates.duration = data.duration;
  }

  if (data.startDate !== undefined) {
    updates.startDate = data.startDate ? new Date(data.startDate) : null;
  }

  if (data.endDate !== undefined) {
    updates.endDate = data.endDate ? new Date(data.endDate) : null;
  }

  const nextStart =
    updates.startDate !== undefined ? updates.startDate : existing.startDate;
  const nextEnd =
    updates.endDate !== undefined ? updates.endDate : existing.endDate;

  // BR-05: end date must be on or after the start date.
  if (nextStart && nextEnd && nextEnd < nextStart) {
    throw new HTTPException(400, {
      message: "End date must be on or after the start date",
    });
  }

  const [updated] = await db
    .update(sprintTable)
    .set(updates)
    .where(eq(sprintTable.id, id))
    .returning();

  if (!updated) {
    throw new HTTPException(500, { message: "Failed to update sprint" });
  }

  await publishEvent("sprintUpdated", {
    sprintId: updated.id,
    projectId: updated.projectId,
    name: updated.name,
    userId: currentUserId,
    oldData: existing,
    newData: updated,
  });

  return updated;
}

export default updateSprint;
