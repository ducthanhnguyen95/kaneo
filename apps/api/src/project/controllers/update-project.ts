import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { projectTable } from "../../database/schema";
import { publishEvent } from "../../events";

async function updateProject(
  id: string,
  name: string,
  icon: string,
  slug: string,
  description: string,
  isPublic: boolean,
  workspaceId: string,
  userId: string,
) {
  const [existingProject] = await db
    .select()
    .from(projectTable)
    .where(
      and(eq(projectTable.id, id), eq(projectTable.workspaceId, workspaceId)),
    );

  const isProjectExisting = Boolean(existingProject);

  if (!isProjectExisting) {
    throw new HTTPException(404, {
      message:
        "Project doesn't exist or doesn't belong to the specified workspace",
    });
  }

  const [updatedProject] = await db
    .update(projectTable)
    .set({
      name,
      icon,
      slug,
      description,
      isPublic,
    })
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

  if (updatedProject) {
    await publishEvent("project.updated", {
      workspaceId,
      projectId: id,
      userId,
      entityId: id,
      entityName: updatedProject.name,
      oldData: existingProject,
      newData: updatedProject,
    });
  }

  return updatedProject;
}

export default updateProject;
