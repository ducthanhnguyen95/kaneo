import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { labelTable } from "../../database/schema";
import { requireWorkspaceAdmin } from "../../utils/validate-workspace-access";

async function deleteWorkspaceLabel(
  id: string,
  userId: string,
  isSystemBot = false,
) {
  const label = await db.query.labelTable.findFirst({
    where: (label, { eq }) => eq(label.id, id),
  });

  if (!label) {
    throw new HTTPException(404, {
      message: "Label not found",
    });
  }

  if (label.taskId) {
    throw new HTTPException(400, {
      message: "A workspace label catalog entry is required",
    });
  }

  if (!label.workspaceId) {
    throw new HTTPException(400, {
      message: "Workspace label is missing its workspace",
    });
  }

  // This operation removes assignments from every project in the workspace.
  // Project membership alone is therefore insufficient authorization.
  if (!isSystemBot) {
    await requireWorkspaceAdmin(userId, label.workspaceId);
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
