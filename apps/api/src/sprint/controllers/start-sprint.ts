import { and, eq, isNull, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { sprintTable, taskTable } from "../../database/schema";
import { publishEvent } from "../../events";

import type { SprintDuration } from "../sprintDuration";

const NAME_MAX_LENGTH = 255;
const GOAL_MAX_LENGTH = 500;

async function startSprint(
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

  if (existing.status !== "planned") {
    throw new HTTPException(400, {
      message: "Only planned sprints can be started",
    });
  }

  // Count active / non-deleted tasks in this sprint
  const [countResult] = await db
    .select({ count: sql<number>`count(*)` })
    .from(taskTable)
    .where(and(eq(taskTable.sprintId, id), eq(taskTable.isDeleted, false)));

  const taskCount = Number(countResult?.count || 0);
  if (taskCount === 0) {
    throw new HTTPException(400, {
      message: "Sprint must have at least one task to start",
    });
  }

  // Check if there is another active sprint in the project
  const [activeSprint] = await db
    .select()
    .from(sprintTable)
    .where(
      and(
        eq(sprintTable.projectId, existing.projectId),
        eq(sprintTable.status, "active"),
        isNull(sprintTable.deletedAt),
      ),
    )
    .limit(1);

  if (activeSprint) {
    throw new HTTPException(400, {
      message:
        "An active sprint already exists. Please complete it before starting a new one.",
    });
  }

  const updates: Partial<typeof sprintTable.$inferInsert> = {
    status: "active",
  };

  if (data.name !== undefined) {
    const trimmedName = data.name.trim();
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
    throw new HTTPException(500, { message: "Failed to start sprint" });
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

export default startSprint;
