import { and, eq, ne } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { labelTable } from "../../database/schema";
import { publishEvent } from "../../events";
import { requireWorkspaceAdmin } from "../../utils/validate-workspace-access";

async function updateLabel(
  id: string,
  name: string,
  color: string,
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

  // A task assignment is project-scoped. Updating one assignment must never
  // mutate matching labels in projects the caller cannot access.
  if (label.taskId) {
    if (name !== label.name) {
      const conflicting = await db.query.labelTable.findFirst({
        where: and(
          eq(labelTable.taskId, label.taskId),
          eq(labelTable.name, name),
          ne(labelTable.id, id),
        ),
      });

      if (conflicting) {
        throw new HTTPException(409, {
          message: `A label named "${name}" already exists on this task`,
        });
      }
    }

    const [updatedLabel] = await db
      .update(labelTable)
      .set({ name, color })
      .where(eq(labelTable.id, id))
      .returning();

    if (updatedLabel) {
      await publishEvent("label.updated", {
        workspaceId: label.workspaceId,
        userId,
        entityId: label.id,
        entityName: updatedLabel.name,
        oldData: label,
        newData: updatedLabel,
      });
    }

    return updatedLabel;
  }

  if (!label.workspaceId) {
    throw new HTTPException(400, {
      message: "Workspace label is missing its workspace",
    });
  }

  // Catalog edits intentionally cascade across every matching assignment in
  // the workspace, so only workspace-wide administrators may perform them.
  if (!isSystemBot) {
    await requireWorkspaceAdmin(userId, label.workspaceId);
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

  if (updatedLabel) {
    await publishEvent("label.updated", {
      workspaceId: label.workspaceId,
      userId,
      entityId: label.id,
      entityName: updatedLabel.name,
      oldData: label,
      newData: updatedLabel,
    });
  }

  return updatedLabel;
}

export default updateLabel;
