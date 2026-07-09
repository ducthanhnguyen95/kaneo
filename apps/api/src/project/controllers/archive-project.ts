import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { projectTable } from "../../database/schema";
import { publishEvent } from "../../events";

async function archiveProject(id: string, workspaceId: string, userId: string) {
  const [existingProject] = await db
    .select()
    .from(projectTable)
    .where(
      and(eq(projectTable.id, id), eq(projectTable.workspaceId, workspaceId)),
    );

  if (!existingProject) {
    throw new HTTPException(404, {
      message:
        "Project doesn't exist or doesn't belong to the specified workspace",
    });
  }

  const [archivedProject] = await db
    .update(projectTable)
    .set({ archivedAt: new Date() })
    .where(eq(projectTable.id, id))
    .returning({
      id: projectTable.id,
      workspaceId: projectTable.workspaceId,
      slug: projectTable.slug,
      icon: projectTable.icon,
      name: projectTable.name,
      description: projectTable.description,
      createdAt: projectTable.createdAt,
      isPublic: projectTable.isPublic,
      archivedAt: projectTable.archivedAt,
    });

  if (!archivedProject) {
    throw new HTTPException(500, {
      message: "Failed to archive project",
    });
  }

  await publishEvent("project.archived", {
    workspaceId,
    projectId: id,
    userId,
    entityId: id,
    entityName: archivedProject.name,
    snapshot: archivedProject,
  });

  return archivedProject;
}

export default archiveProject;
