import { and, eq, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import * as schema from "../../database/schema";
import { ensureWorkspaceWorkflowDefaults } from "./seed-workspace-defaults";

export type ConflictItem = {
  type: string;
  currentStatus: string;
  count: number;
  availableTargetStatuses: Array<{
    name: string;
    category: string;
  }>;
};

export async function checkProjectConflicts(projectId: string) {
  const [project] = await db
    .select()
    .from(schema.projectTable)
    .where(eq(schema.projectTable.id, projectId))
    .limit(1);

  if (!project) {
    throw new HTTPException(404, { message: "Project not found" });
  }

  const workspaceStatuses = await ensureWorkspaceWorkflowDefaults(
    project.workspaceId,
  );

  // Group workspace valid status names by issue type
  const validStatusesByType = new Map<
    string,
    Array<{ name: string; category: string }>
  >();
  for (const st of workspaceStatuses) {
    const list = validStatusesByType.get(st.type) ?? [];
    list.push({ name: st.name, category: st.category });
    validStatusesByType.set(st.type, list);
  }

  // Find all non-deleted tasks in project
  const tasksInProject = await db
    .select({
      type: schema.taskTable.type,
      status:
        sql<string>`COALESCE(${schema.workflowStatusTable.name}, ${schema.taskTable.status})`.as(
          "status",
        ),
    })
    .from(schema.taskTable)
    .leftJoin(
      schema.workflowStatusTable,
      eq(schema.taskTable.statusId, schema.workflowStatusTable.id),
    )
    .where(
      and(
        eq(schema.taskTable.projectId, projectId),
        eq(schema.taskTable.isDeleted, false),
      ),
    );

  const conflictsMap = new Map<
    string,
    { type: string; currentStatus: string; count: number }
  >();

  const { normalizeStatusString } = await import(
    "../../task/validate-task-fields"
  );

  for (const t of tasksInProject) {
    const validList = validStatusesByType.get(t.type) ?? [];
    const isValid = validList.some(
      (validSt) =>
        normalizeStatusString(validSt.name) === normalizeStatusString(t.status),
    );

    if (!isValid) {
      const key = `${t.type}:::${t.status}`;
      const existing = conflictsMap.get(key) ?? {
        type: t.type,
        currentStatus: t.status,
        count: 0,
      };
      existing.count += 1;
      conflictsMap.set(key, existing);
    }
  }

  const conflicts: ConflictItem[] = [];
  for (const c of conflictsMap.values()) {
    const availableTargets = validStatusesByType.get(c.type) ?? [];
    conflicts.push({
      ...c,
      availableTargetStatuses: availableTargets,
    });
  }

  return {
    hasConflicts: conflicts.length > 0,
    conflicts,
  };
}
