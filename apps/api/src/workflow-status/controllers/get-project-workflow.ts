import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import * as schema from "../../database/schema";
import {
  cloneWorkspaceWorkflowToProject,
  ensureWorkspaceWorkflowDefaults,
} from "./seed-workspace-defaults";

export async function getProjectWorkflow(projectId: string) {
  const [project] = await db
    .select()
    .from(schema.projectTable)
    .where(eq(schema.projectTable.id, projectId))
    .limit(1);

  if (!project) {
    throw new HTTPException(404, { message: "Project not found" });
  }

  if (project.applyWorkflowScheme) {
    const statuses = await ensureWorkspaceWorkflowDefaults(project.workspaceId);
    return {
      applyWorkflowScheme: true,
      statuses: statuses.sort((a, b) => a.position - b.position),
    };
  }

  let customStatuses = await db
    .select()
    .from(schema.workflowStatusTable)
    .where(
      and(
        eq(schema.workflowStatusTable.scope, "project"),
        eq(schema.workflowStatusTable.projectId, projectId),
      ),
    );

  if (customStatuses.length === 0) {
    customStatuses = await cloneWorkspaceWorkflowToProject(
      project.workspaceId,
      projectId,
    );
  }

  return {
    applyWorkflowScheme: false,
    statuses: customStatuses.sort((a, b) => a.position - b.position),
  };
}
