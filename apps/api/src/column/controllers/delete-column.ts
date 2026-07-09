import { and, eq, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { columnTable, projectTable, taskTable } from "../../database/schema";
import { publishEvent } from "../../events";

async function deleteColumn(id: string, userId: string) {
  const existing = await db.query.columnTable.findFirst({
    where: eq(columnTable.id, id),
  });

  if (!existing) {
    throw new HTTPException(404, { message: "Column not found" });
  }

  // Only active (non-soft-deleted) tasks should block deletion. Trashed tasks
  // are hidden from the board, so a column holding only trashed tasks appears
  // empty to the user and must be deletable.
  const [taskCount] = await db
    .select({ count: sql<number>`count(*)` })
    .from(taskTable)
    .where(and(eq(taskTable.columnId, id), eq(taskTable.isDeleted, false)));

  if (taskCount && taskCount.count > 0) {
    throw new HTTPException(409, {
      message:
        "Cannot delete column that contains tasks. Move or delete tasks first.",
    });
  }

  await db.delete(columnTable).where(eq(columnTable.id, id));

  const [project] = await db
    .select({ workspaceId: projectTable.workspaceId })
    .from(projectTable)
    .where(eq(projectTable.id, existing.projectId))
    .limit(1);

  await publishEvent("column.deleted", {
    workspaceId: project?.workspaceId,
    projectId: existing.projectId,
    userId,
    entityId: id,
    entityName: existing.name,
    snapshot: existing,
  });

  return existing;
}

export default deleteColumn;
