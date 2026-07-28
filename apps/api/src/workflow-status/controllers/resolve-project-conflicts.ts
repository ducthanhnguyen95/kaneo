import { and, eq, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import * as schema from "../../database/schema";
import { publishEvent } from "../../events";

export type MappingItem = {
  type: string;
  fromStatus: string;
  toStatus: string;
};

export async function resolveProjectConflicts(
  projectId: string,
  mappings: MappingItem[],
) {
  const [project] = await db
    .select()
    .from(schema.projectTable)
    .where(eq(schema.projectTable.id, projectId))
    .limit(1);

  if (!project) {
    throw new HTTPException(404, { message: "Project not found" });
  }

  // Bulk update task statuses according to mappings
  if (mappings && mappings.length > 0) {
    for (const m of mappings) {
      if (!m.toStatus || !m.toStatus.trim()) {
        throw new HTTPException(400, {
          message: `Target status is required for mapping '${m.fromStatus}' in type '${m.type}'.`,
        });
      }

      const targetWorkspaceStatus =
        await db.query.workflowStatusTable.findFirst({
          where: and(
            eq(schema.workflowStatusTable.scope, "workspace"),
            eq(schema.workflowStatusTable.workspaceId, project.workspaceId),
            eq(schema.workflowStatusTable.type, m.type),
            eq(schema.workflowStatusTable.name, m.toStatus.trim()),
          ),
        });

      if (!targetWorkspaceStatus) {
        throw new HTTPException(400, {
          message: `Workspace status '${m.toStatus}' not found for type '${m.type}'.`,
        });
      }

      await db
        .update(schema.taskTable)
        .set({
          status: targetWorkspaceStatus.name,
          statusId: targetWorkspaceStatus.id,
          columnId: null,
        })
        .where(
          and(
            eq(schema.taskTable.projectId, projectId),
            eq(schema.taskTable.type, m.type),
            eq(schema.taskTable.status, m.fromStatus),
            eq(schema.taskTable.isDeleted, false),
          ),
        );
    }
  }

  // Update statusId for all non-conflicting tasks to use the workspace status IDs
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

  // Update statusId for all workflow rules to use the workspace status IDs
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

  // Set applyWorkflowScheme = true
  await db
    .update(schema.projectTable)
    .set({ applyWorkflowScheme: true })
    .where(eq(schema.projectTable.id, projectId));

  await publishEvent("project.workflow_updated", { projectId });

  return { success: true };
}
