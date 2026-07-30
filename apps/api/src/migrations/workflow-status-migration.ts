import { and, eq, sql } from "drizzle-orm";
import db from "../database";
import * as schema from "../database/schema";
import {
  ensureWorkspaceWorkflowDefaults,
  ISSUE_TYPES,
} from "../workflow-status/controllers/seed-workspace-defaults";

export async function migrateLegacyProjectWorkflows() {
  // Repoint references before removing duplicates. Deleting a referenced status
  // directly can either fail on task.status_id or cascade workflow rules.
  await db.execute(sql`
    WITH ranked_statuses AS (
      SELECT
        id,
        FIRST_VALUE(id) OVER (
          PARTITION BY scope, project_id, workspace_id, type, name
          ORDER BY id
        ) AS canonical_id
      FROM workflow_status
    )
    UPDATE task t
    SET status_id = ranked.canonical_id
    FROM ranked_statuses ranked
    WHERE t.status_id = ranked.id
      AND ranked.id <> ranked.canonical_id
  `);
  await db.execute(sql`
    WITH ranked_statuses AS (
      SELECT
        id,
        FIRST_VALUE(id) OVER (
          PARTITION BY scope, project_id, workspace_id, type, name
          ORDER BY id
        ) AS canonical_id
      FROM workflow_status
    )
    UPDATE workflow_rule rule
    SET status_id = ranked.canonical_id
    FROM ranked_statuses ranked
    WHERE rule.status_id = ranked.id
      AND ranked.id <> ranked.canonical_id
  `);
  await db.execute(sql`
    DELETE FROM workflow_status a
    USING workflow_status b
    WHERE a.id > b.id
      AND a.scope = b.scope
      AND a.project_id IS NOT DISTINCT FROM b.project_id
      AND a.workspace_id IS NOT DISTINCT FROM b.workspace_id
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

    const existingKeys = new Set(
      existingStatuses.map((status) => `${status.type}:${status.name}`),
    );
    const rowsToInsert = ISSUE_TYPES.flatMap((type) =>
      statusListToSeed
        .filter((status) => !existingKeys.has(`${type}:${status.name}`))
        .map((status) => ({
          scope: "project",
          workspaceId: null,
          projectId: proj.id,
          type,
          name: status.name,
          category: status.category,
          position: status.position,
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
        AND regexp_replace(lower(trim(ws.name)), '[-_[:space:]]+', '', 'g')
          = regexp_replace(lower(trim("task".status)), '[-_[:space:]]+', '', 'g')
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
        AND regexp_replace(lower(trim(ws.name)), '[-_[:space:]]+', '', 'g')
          = regexp_replace(lower(trim("task".status)), '[-_[:space:]]+', '', 'g')
      LIMIT 1
    )
    WHERE status_id IS NULL;
  `);

  // Preserve unresolved legacy values instead of silently moving the Kaneo
  // task to To Do while its linked Jira issue remains in another status.
  await db.execute(sql`
    UPDATE "task" t
    SET status = ws.name
    FROM "workflow_status" ws
    WHERE t.status_id = ws.id
      AND t.status IS DISTINCT FROM ws.name;
  `);

  // Migrate workflow rules against either the project or inherited workspace.
  await db.execute(sql`
    UPDATE "workflow_rule"
    SET status_id = (
      SELECT ws.id
      FROM "workflow_status" ws
      JOIN "project" p ON p.id = "workflow_rule".project_id
      JOIN "column" c
        ON c.id = "workflow_rule".column_id
       AND regexp_replace(lower(trim(c.name)), '[-_[:space:]]+', '', 'g')
         = regexp_replace(lower(trim(ws.name)), '[-_[:space:]]+', '', 'g')
      WHERE (
          p.apply_workflow_scheme = false
          AND ws.scope = 'project'
          AND ws.project_id = p.id
        ) OR (
          p.apply_workflow_scheme = true
          AND ws.scope = 'workspace'
          AND ws.workspace_id = p.workspace_id
        )
      ORDER BY ws.position
      LIMIT 1
    )
    WHERE status_id IS NULL AND column_id IS NOT NULL;
  `);

  console.log("✅ Tasks and workflow rules status_id migration completed!");
}
