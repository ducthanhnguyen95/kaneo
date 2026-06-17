import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { labelTable } from "../../database/schema";

async function updateLabel(id: string, name: string, color: string) {
  const label = await db.query.labelTable.findFirst({
    where: (label, { eq }) => eq(label.id, id),
  });

  if (!label) {
    throw new HTTPException(404, {
      message: "Label not found",
    });
  }

  // Labels are denormalized: a label name lives on a workspace catalog row
  // (taskId null) plus one row per task it is assigned to. Rename/recolor
  // every row sharing the name so the label stays consistent everywhere.
  if (!label.workspaceId) {
    const [updatedLabel] = await db
      .update(labelTable)
      .set({ name, color })
      .where(eq(labelTable.id, id))
      .returning();

    return updatedLabel;
  }

  if (name !== label.name) {
    const conflicting = await db.query.labelTable.findFirst({
      where: and(
        eq(labelTable.workspaceId, label.workspaceId),
        eq(labelTable.name, name),
      ),
    });

    if (conflicting) {
      throw new HTTPException(409, {
        message: `A label named "${name}" already exists in this workspace`,
      });
    }
  }

  await db
    .update(labelTable)
    .set({ name, color })
    .where(
      and(
        eq(labelTable.workspaceId, label.workspaceId),
        eq(labelTable.name, label.name),
      ),
    );

  const updatedLabel = await db.query.labelTable.findFirst({
    where: (row, { eq }) => eq(row.id, id),
  });

  return updatedLabel;
}

export default updateLabel;
