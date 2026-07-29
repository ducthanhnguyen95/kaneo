import { and, eq, inArray, isNull, notInArray } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { columnTable, sprintTable, taskTable } from "../../database/schema";
import { publishEvent } from "../../events";

async function completeSprint(
  id: string,
  data: {
    destinationSprintId?: string | null;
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

  if (existing.status !== "active") {
    throw new HTTPException(400, {
      message: "Only active sprints can be completed",
    });
  }

  // Identify the project's final columns
  const columns = await db
    .select()
    .from(columnTable)
    .where(eq(columnTable.projectId, existing.projectId));

  const finalColumnSlugs = columns.filter((c) => c.isFinal).map((c) => c.slug);

  // Find incomplete tasks in this sprint
  const conditions = [
    eq(taskTable.sprintId, id),
    eq(taskTable.isDeleted, false),
  ];
  if (finalColumnSlugs.length > 0) {
    conditions.push(notInArray(taskTable.status, finalColumnSlugs));
  }

  const incompleteTasks = await db
    .select()
    .from(taskTable)
    .where(and(...conditions));

  if (incompleteTasks.length > 0) {
    const destId = data.destinationSprintId;
    if (destId) {
      // Validate destination sprint
      const [destination] = await db
        .select()
        .from(sprintTable)
        .where(and(eq(sprintTable.id, destId), isNull(sprintTable.deletedAt)))
        .limit(1);

      if (!destination || destination.projectId !== existing.projectId) {
        throw new HTTPException(400, {
          message:
            "Destination sprint does not exist or belongs to another project",
        });
      }

      if (destination.status === "completed") {
        throw new HTTPException(400, {
          message: "Destination sprint is already completed",
        });
      }
    }

    // Move incomplete tasks to the destination (or null if backlog)
    const taskIds = incompleteTasks.map((t) => t.id);
    await db
      .update(taskTable)
      .set({ sprintId: destId || null })
      .where(inArray(taskTable.id, taskIds));
  }

  // Complete the target sprint
  const [updated] = await db
    .update(sprintTable)
    .set({ status: "completed" })
    .where(eq(sprintTable.id, id))
    .returning();

  if (!updated) {
    throw new HTTPException(500, { message: "Failed to complete sprint" });
  }

  // Publish event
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

export default completeSprint;
