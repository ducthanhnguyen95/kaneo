import { and, eq, isNull, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { sprintTable, taskTable } from "../../database/schema";
import { publishEvent } from "../../events";

async function deleteSprint(id: string, currentUserId: string) {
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
      message: "Only planned sprints can be deleted",
    });
  }

  // Count active / non-deleted tasks in this sprint
  const [countResult] = await db
    .select({ count: sql<number>`count(*)` })
    .from(taskTable)
    .where(and(eq(taskTable.sprintId, id), eq(taskTable.isDeleted, false)));

  const taskCount = Number(countResult?.count || 0);
  if (taskCount > 0) {
    throw new HTTPException(400, {
      message: "Sprint is not empty and cannot be deleted",
    });
  }

  await db
    .update(sprintTable)
    .set({
      deletedAt: new Date(),
    })
    .where(eq(sprintTable.id, id));

  await publishEvent("sprintDeleted", {
    sprintId: existing.id,
    projectId: existing.projectId,
    name: existing.name,
    userId: currentUserId,
    snapshot: existing,
  });
}

export default deleteSprint;
