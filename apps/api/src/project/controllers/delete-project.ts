import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { projectTable } from "../../database/schema";
import { publishEvent } from "../../events";
import getProject from "./get-project";

async function deleteProject(id: string, workspaceId: string, userId: string) {
  const existingProject = await getProject(id, workspaceId);

  const [deletedProject] = await db
    .delete(projectTable)
    .where(eq(projectTable.id, id))
    .returning();

  if (!deletedProject) {
    throw new HTTPException(500, {
      message: "Failed to delete project",
    });
  }

  await publishEvent("project.deleted", {
    workspaceId,
    projectId: id,
    userId,
    entityId: id,
    entityName: existingProject.name,
    snapshot: existingProject,
  });

  return existingProject;
}

export default deleteProject;
