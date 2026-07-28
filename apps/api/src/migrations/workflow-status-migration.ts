import { and, eq, sql } from "drizzle-orm";
import db from "../database";
import * as schema from "../database/schema";
import {
  ensureWorkspaceWorkflowDefaults,
  ISSUE_TYPES,
} from "../workflow-status/controllers/seed-workspace-defaults";

export async function migrateLegacyProjectWorkflows() {
  // Deduplicate existing statuses to repair any duplicates in the database
  await db.execute(sql`
    DELETE FROM workflow_status a
    USING workflow_status b
    WHERE a.id > b.id
      AND a.scope = b.scope
      AND (a.project_id = b.project_id OR (a.project_id IS NULL AND b.project_id IS NULL))
      AND (a.workspace_id = b.workspace_id OR (a.workspace_id IS NULL AND b.workspace_id IS NULL))
      AND a.type = b.type
      AND a.name = b.name
  `);

  // Seed workspace workflow status defaults for all existing workspaces
  const allWorkspaces = await db.select().from(schema.workspaceTable);
  for (const ws of allWorkspaces) {
    await ensureWorkspaceWorkflowDefaults(ws.id);
  }

  const legacyProjects = await db
    .select()
    .from(schema.projectTable)
    .where(eq(schema.projectTable.applyWorkflowScheme, false));

  for (const proj of legacyProjects) {
    const existingStatuses = await db
      .select()
      .from(schema.workflowStatusTable)
      .where(
        and(
          eq(schema.workflowStatusTable.scope, "project"),
          eq(schema.workflowStatusTable.projectId, proj.id),
        ),
      );

    if (existingStatuses.length > 0) {
      continue;
    }

    // Fetch existing project columns from columnTable
    const projectColumns = await db
      .select()
      .from(schema.columnTable)
      .where(eq(schema.columnTable.projectId, proj.id));

    const sortedColumns = projectColumns.sort(
      (a, b) => a.position - b.position,
    );

    let statusListToSeed: Array<{
      name: string;
      category: string;
      position: number;
    }> = [];

    if (sortedColumns.length > 0) {
      statusListToSeed = sortedColumns.map((col, idx) => {
        let cat = "in_progress";
        if (idx === 0) cat = "todo";
        else if (col.isFinal || idx === sortedColumns.length - 1) cat = "done";

        return {
          name: col.name,
          category: cat,
          position: col.position ?? idx,
        };
      });
    } else {
      statusListToSeed = [
        { name: "To Do", category: "todo", position: 0 },
        { name: "In Progress", category: "in_progress", position: 1 },
        { name: "Done", category: "done", position: 2 },
      ];
    }

    const rowsToInsert = ISSUE_TYPES.flatMap((type) =>
      statusListToSeed.map((st) => ({
        scope: "project",
        workspaceId: null,
        projectId: proj.id,
        type,
        name: st.name,
        category: st.category,
        position: st.position,
      })),
    );

    if (rowsToInsert.length > 0) {
      await db.insert(schema.workflowStatusTable).values(rowsToInsert);
    }
  }

  // Migrate tasks and workflow rules to use the new status IDs
  await migrateTasksToStatusIds();
}

async function migrateTasksToStatusIds() {
  console.log("🔄 Migrating task.status_id and workflow_rule.status_id...");

  // 1. For tasks in custom projects (apply_workflow_scheme = false)
  await db.execute(sql`
    UPDATE "task"
    SET status_id = (
      SELECT ws.id 
      FROM "workflow_status" ws
      JOIN "column" c ON c.name = ws.name
      WHERE ws.project_id = "task".project_id
        AND ws.type = "task".type
        AND c.id = "task".column_id
    )
    WHERE status_id IS NULL AND column_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM "project" p WHERE p.id = "task".project_id AND p.apply_workflow_scheme = false
    );
  `);

  // 2. For tasks in inherited projects (apply_workflow_scheme = true)
  await db.execute(sql`
    UPDATE "task"
    SET status_id = (
      SELECT ws.id 
      FROM "workflow_status" ws
      JOIN "project" p ON p.id = "task".project_id
      JOIN "column" c ON c.name = ws.name
      WHERE p.apply_workflow_scheme = true
        AND ws.scope = 'workspace'
        AND ws.workspace_id = p.workspace_id
        AND ws.type = "task".type
        AND c.id = "task".column_id
    )
    WHERE status_id IS NULL AND column_id IS NOT NULL;
  `);

  // 3. Fallback matching task.status string to workflow_status.name for custom projects
  await db.execute(sql`
    UPDATE "task"
    SET status_id = (
      SELECT ws.id 
      FROM "workflow_status" ws
      WHERE ws.project_id = "task".project_id
        AND ws.type = "task".type
        AND LOWER(TRIM(ws.name)) = LOWER(TRIM("task".status))
      LIMIT 1
    )
    WHERE status_id IS NULL AND EXISTS (
      SELECT 1 FROM "project" p WHERE p.id = "task".project_id AND p.apply_workflow_scheme = false
    );
  `);

  // 4. Fallback matching task.status string to workflow_status.name for inherited projects
  await db.execute(sql`
    UPDATE "task"
    SET status_id = (
      SELECT ws.id 
      FROM "workflow_status" ws
      JOIN "project" p ON p.id = "task".project_id
      WHERE p.apply_workflow_scheme = true
        AND ws.scope = 'workspace'
        AND ws.workspace_id = p.workspace_id
        AND ws.type = "task".type
        AND LOWER(TRIM(ws.name)) = LOWER(TRIM("task".status))
      LIMIT 1
    )
    WHERE status_id IS NULL;
  `);

  // 5. Absolute fallback to first 'todo' status for custom projects
  await db.execute(sql`
    UPDATE "task"
    SET status_id = (
      SELECT ws.id 
      FROM "workflow_status" ws
      WHERE ws.project_id = "task".project_id
        AND ws.type = "task".type
        AND ws.category = 'todo'
      ORDER BY ws.position ASC
      LIMIT 1
    )
    WHERE status_id IS NULL AND EXISTS (
      SELECT 1 FROM "project" p WHERE p.id = "task".project_id AND p.apply_workflow_scheme = false
    );
  `);

  // 6. Absolute fallback to first 'todo' status for inherited projects
  await db.execute(sql`
    UPDATE "task"
    SET status_id = (
      SELECT ws.id 
      FROM "workflow_status" ws
      JOIN "project" p ON p.id = "task".project_id
      WHERE p.apply_workflow_scheme = true
        AND ws.scope = 'workspace'
        AND ws.workspace_id = p.workspace_id
        AND ws.type = "task".type
        AND ws.category = 'todo'
      ORDER BY ws.position ASC
      LIMIT 1
    )
    WHERE status_id IS NULL;
  `);

  // 7. Migrate workflow_rule.status_id matching workspace or project status ID
  await db.execute(sql`
    UPDATE "workflow_rule"
    SET status_id = (
      SELECT ws.id 
      FROM "workflow_status" ws
      JOIN "column" c ON c.name = ws.name
      WHERE ws.project_id = "workflow_rule".project_id
        AND c.id = "workflow_rule".column_id
      LIMIT 1
    )
    WHERE status_id IS NULL AND column_id IS NOT NULL;
  `);

  console.log("✅ Tasks and workflow rules status_id migration completed!");
}
