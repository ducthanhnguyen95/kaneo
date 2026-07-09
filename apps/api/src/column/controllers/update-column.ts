import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { columnTable, projectTable, taskTable } from "../../database/schema";
import { publishEvent } from "../../events";
import { VIRTUAL_STATUSES } from "../../task/validate-task-fields";
import { toSlug } from "./create-column";

async function updateColumn(
  id: string,
  data: {
    name?: string;
    icon?: string | null;
    color?: string | null;
    isFinal?: boolean;
  },
  userId: string,
) {
  const existing = await db.query.columnTable.findFirst({
    where: eq(columnTable.id, id),
  });

  if (!existing) {
    throw new HTTPException(404, { message: "Column not found" });
  }

  // Renaming a column must also update its slug so the old name/slug is freed.
  // The slug only changes when the new name produces a different slug.
  let nextSlug: string | undefined;
  if (data.name !== undefined) {
    const slug = toSlug(data.name);

    if (!slug) {
      throw new HTTPException(400, {
        message: "Column name must contain at least one alphanumeric character",
      });
    }

    if (slug !== existing.slug) {
      if ((VIRTUAL_STATUSES as readonly string[]).includes(slug)) {
        throw new HTTPException(409, {
          message: `Column slug "${slug}" is reserved for virtual task statuses`,
        });
      }

      const conflict = await db
        .select({ id: columnTable.id })
        .from(columnTable)
        .where(
          and(
            eq(columnTable.projectId, existing.projectId),
            eq(columnTable.slug, slug),
          ),
        );

      if (conflict.length > 0) {
        throw new HTTPException(409, {
          message: `Column with slug "${slug}" already exists in this project`,
        });
      }

      nextSlug = slug;
    }
  }

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(columnTable)
      .set({
        ...(data.name !== undefined && { name: data.name }),
        ...(nextSlug !== undefined && { slug: nextSlug }),
        ...(data.icon !== undefined && { icon: data.icon }),
        ...(data.color !== undefined && { color: data.color }),
        ...(data.isFinal !== undefined && { isFinal: data.isFinal }),
      })
      .where(eq(columnTable.id, id))
      .returning();

    // The board groups tasks by `task.status === column.slug`, so a slug change
    // must migrate existing tasks (including trashed ones) to the new status to
    // avoid orphaning them.
    if (nextSlug !== undefined) {
      await tx
        .update(taskTable)
        .set({ status: nextSlug })
        .where(
          and(
            eq(taskTable.projectId, existing.projectId),
            eq(taskTable.status, existing.slug),
          ),
        );
    }

    return row;
  });

  if (!updated) {
    throw new HTTPException(500, { message: "Failed to update column" });
  }

  const [project] = await db
    .select({ workspaceId: projectTable.workspaceId })
    .from(projectTable)
    .where(eq(projectTable.id, updated.projectId))
    .limit(1);

  await publishEvent("column.updated", {
    workspaceId: project?.workspaceId,
    projectId: updated.projectId,
    userId,
    entityId: id,
    entityName: updated.name,
    oldData: existing,
    newData: updated,
  });

  return updated;
}

export default updateColumn;
