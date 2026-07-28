import { and, eq, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import * as schema from "../../database/schema";
import { publishEvent } from "../../events";
import { checkProjectConflicts } from "./check-project-conflicts";
import { cloneWorkspaceWorkflowToProject } from "./seed-workspace-defaults";

export async function toggleProjectScheme(
  projectId: string,
  applyWorkflowScheme: boolean,
) {
  const [project] = await db
    .select()
    .from(schema.projectTable)
    .where(eq(schema.projectTable.id, projectId))
    .limit(1);

  if (!project) {
    throw new HTTPException(404, { message: "Project not found" });
  }

  if (applyWorkflowScheme === false) {
    // Clone workspace workflow scheme to project custom statuses if needed
    await cloneWorkspaceWorkflowToProject(project.workspaceId, projectId);

    // Update all tasks in this project to point to the new custom project-level status IDs
    await db.execute(sql`
      UPDATE "task"
      SET status_id = (
        SELECT ws.id
        FROM "workflow_status" ws
        WHERE ws.scope = 'project'
          AND ws.project_id = ${projectId}
          AND ws.type = "task".type
          AND LOWER(TRIM(ws.name)) = LOWER(TRIM("task".status))
        LIMIT 1
      )
      WHERE project_id = ${projectId} AND is_deleted = false;
    `);

    // Update all workflow rules to point to the new custom project-level status IDs
    await db.execute(sql`
      UPDATE "workflow_rule"
      SET status_id = (
        SELECT ws.id
        FROM "workflow_status" ws
        WHERE ws.scope = 'project'
          AND ws.project_id = ${projectId}
          AND LOWER(TRIM(ws.name)) = (
            SELECT name FROM "workflow_status" old_ws WHERE old_ws.id = "workflow_rule".status_id
          )
        LIMIT 1
      )
      WHERE project_id = ${projectId};
    `);

    await db
      .update(schema.projectTable)
      .set({ applyWorkflowScheme: false })
      .where(eq(schema.projectTable.id, projectId));

    await publishEvent("project.workflow_updated", { projectId });

    return { applyWorkflowScheme: false };
  }

  // If turning ON (true), check for status conflicts first
  const conflictResult = await checkProjectConflicts(projectId);

  if (conflictResult.hasConflicts) {
    throw new HTTPException(409, {
      message:
        "Custom statuses containing tasks were found that don't exist in the workspace scheme.",
      res: new Response(
        JSON.stringify({
          error: "CONFLICTS_FOUND",
          hasConflicts: true,
          conflicts: conflictResult.conflicts,
        }),
        {
          status: 409,
          headers: { "Content-Type": "application/json" },
        },
      ),
    });
  }

  // Update statusId for all non-conflicting tasks to use the workspace status IDs before deleting
  await db.execute(sql`
    UPDATE "task"
    SET status_id = (
      SELECT ws.id
      FROM "workflow_status" ws
      WHERE ws.scope = 'workspace'
        AND ws.workspace_id = ${project.workspaceId}
        AND ws.type = "task".type
        AND LOWER(TRIM(ws.name)) = LOWER(TRIM("task".status))
      LIMIT 1
    )
    WHERE project_id = ${projectId} AND is_deleted = false;
  `);

  // Update statusId for all workflow rules to use the workspace status IDs before deleting
  await db.execute(sql`
    UPDATE "workflow_rule"
    SET status_id = (
      SELECT ws.id
      FROM "workflow_status" ws
      WHERE ws.scope = 'workspace'
        AND ws.workspace_id = ${project.workspaceId}
        AND LOWER(TRIM(ws.name)) = (
          SELECT name FROM "workflow_status" old_ws WHERE old_ws.id = "workflow_rule".status_id
        )
      LIMIT 1
    )
    WHERE project_id = ${projectId};
  `);

  // Delete project custom workflow status records
  await db
    .delete(schema.workflowStatusTable)
    .where(
      and(
        eq(schema.workflowStatusTable.scope, "project"),
        eq(schema.workflowStatusTable.projectId, projectId),
      ),
    );

  await db
    .update(schema.projectTable)
    .set({ applyWorkflowScheme: true })
    .where(eq(schema.projectTable.id, projectId));

  await publishEvent("project.workflow_updated", { projectId });

  return { applyWorkflowScheme: true };
}
