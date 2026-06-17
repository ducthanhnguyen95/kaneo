import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { labelTable } from "../../database/schema";

async function deleteWorkspaceLabel(id: string) {
  const label = await db.query.labelTable.findFirst({
    where: (label, { eq }) => eq(label.id, id),
  });

  if (!label) {
    throw new HTTPException(404, {
      message: "Label not found",
    });
  }

  // Remove the catalog row and every task assignment sharing this label name
  // so the label disappears from the whole workspace at once.
  if (!label.workspaceId) {
    const [deletedLabel] = await db
      .delete(labelTable)
      .where(eq(labelTable.id, id))
      .returning();

    return deletedLabel;
  }

  const deleted = await db
    .delete(labelTable)
    .where(
      and(
        eq(labelTable.workspaceId, label.workspaceId),
        eq(labelTable.name, label.name),
      ),
    )
    .returning();

  return {
    workspaceId: label.workspaceId,
    name: label.name,
    deletedCount: deleted.length,
  };
}

export default deleteWorkspaceLabel;
