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

  const existingKeys = new Set(
    existing.map((status) => `${status.type}:${status.name}`),
  );
  const rowsToInsert = ISSUE_TYPES.flatMap((type) =>
    DEFAULT_STATUSES.filter(
      (status) => !existingKeys.has(`${type}:${status.name}`),
    ).map((status) => ({
      scope: "workspace",
      workspaceId,
      projectId: null,
      type,
      name: status.name,
      category: status.category,
      position: status.position,
    })),
  );

  if (rowsToInsert.length > 0) {
    await db.insert(schema.workflowStatusTable).values(rowsToInsert);
  }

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

  const existingKeys = new Set(
    existingProjectStatuses.map((status) => `${status.type}:${status.name}`),
  );
  const rowsToInsert = workspaceStatuses
    .filter((status) => !existingKeys.has(`${status.type}:${status.name}`))
    .map((status) => ({
      scope: "project",
      workspaceId: null,
      projectId,
      type: status.type,
      name: status.name,
      category: status.category,
      position: status.position,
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
