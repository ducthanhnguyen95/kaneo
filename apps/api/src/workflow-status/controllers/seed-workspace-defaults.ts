import { and, eq } from "drizzle-orm";
import db from "../../database";
import * as schema from "../../database/schema";

export const ISSUE_TYPES = [
  "epic",
  "story",
  "task",
  "bug",
  "change_request",
  "uat_bug",
  "other",
  "subtask",
] as const;

export type IssueType = (typeof ISSUE_TYPES)[number];

export const DEFAULT_STATUSES = [
  { name: "To Do", category: "todo", position: 0 },
  { name: "In Progress", category: "in_progress", position: 1 },
  { name: "Done", category: "done", position: 2 },
];

export async function ensureWorkspaceWorkflowDefaults(workspaceId: string) {
  const existing = await db
    .select()
    .from(schema.workflowStatusTable)
    .where(
      and(
        eq(schema.workflowStatusTable.scope, "workspace"),
        eq(schema.workflowStatusTable.workspaceId, workspaceId),
      ),
    );

  if (existing.length > 0) {
    return existing;
  }

  const rowsToInsert = ISSUE_TYPES.flatMap((type) =>
    DEFAULT_STATUSES.map((status) => ({
      scope: "workspace",
      workspaceId,
      projectId: null,
      type,
      name: status.name,
      category: status.category,
      position: status.position,
    })),
  );

  await db.insert(schema.workflowStatusTable).values(rowsToInsert);

  return db
    .select()
    .from(schema.workflowStatusTable)
    .where(
      and(
        eq(schema.workflowStatusTable.scope, "workspace"),
        eq(schema.workflowStatusTable.workspaceId, workspaceId),
      ),
    );
}

export async function cloneWorkspaceWorkflowToProject(
  workspaceId: string,
  projectId: string,
) {
  const workspaceStatuses = await ensureWorkspaceWorkflowDefaults(workspaceId);

  const existingProjectStatuses = await db
    .select()
    .from(schema.workflowStatusTable)
    .where(
      and(
        eq(schema.workflowStatusTable.scope, "project"),
        eq(schema.workflowStatusTable.projectId, projectId),
      ),
    );

  if (existingProjectStatuses.length > 0) {
    return existingProjectStatuses;
  }

  const rowsToInsert = workspaceStatuses.map((st) => ({
    scope: "project",
    workspaceId: null,
    projectId,
    type: st.type,
    name: st.name,
    category: st.category,
    position: st.position,
  }));

  if (rowsToInsert.length > 0) {
    await db.insert(schema.workflowStatusTable).values(rowsToInsert);
  }

  return db
    .select()
    .from(schema.workflowStatusTable)
    .where(
      and(
        eq(schema.workflowStatusTable.scope, "project"),
        eq(schema.workflowStatusTable.projectId, projectId),
      ),
    );
}
