import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import * as schema from "../../database/schema";
import { publishEvent } from "../../events";

export type StatusInput = {
  id?: string;
  name: string;
  category: string;
  position: number;
};

function isTodoCategory(category: string): boolean {
  const norm = category
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
  return (
    norm === "todo" ||
    norm === "to_do" ||
    norm === "backlog" ||
    norm === "planned"
  );
}

export async function updateWorkspaceWorkflow(
  workspaceId: string,
  type: string,
  statuses: StatusInput[],
  statusMappings?: Array<{ fromStatusId: string; toStatusId: string }>,
) {
  if (!statuses || statuses.length === 0) {
    throw new HTTPException(400, {
      message: "At least one status is required for an issue type.",
    });
  }

  // Sort by position and re-assign sequential 0-indexed positions
  const sortedStatuses = [...statuses]
    .sort((a, b) => a.position - b.position)
    .map((s, idx) => ({ ...s, position: idx }));

  const hasTodo = sortedStatuses.some((s) => isTodoCategory(s.category));
  if (!hasTodo) {
    throw new HTTPException(400, {
      message: "At least one status must belong to the 'To Do' category.",
    });
  }

  const namesSet = new Set<string>();
  for (const s of sortedStatuses) {
    const trimmed = s.name.replace(/\s+/g, "").toLowerCase();
    if (!trimmed) {
      throw new HTTPException(400, {
        message: "Status name cannot be empty.",
      });
    }
    if (namesSet.has(trimmed)) {
      throw new HTTPException(400, {
        message: `Duplicate status name '${s.name}' is not allowed for type '${type}'.`,
      });
    }
    namesSet.add(trimmed);
  }

  // Fetch current database statuses for this workspace and type
  const existingDbStatuses = await db
    .select()
    .from(schema.workflowStatusTable)
    .where(
      and(
        eq(schema.workflowStatusTable.scope, "workspace"),
        eq(schema.workflowStatusTable.workspaceId, workspaceId),
        eq(schema.workflowStatusTable.type, type),
      ),
    );

  const existingDbIds = new Set(existingDbStatuses.map((ds) => ds.id));
  const inputWithIds = sortedStatuses.filter(
    (s) => s.id && existingDbIds.has(s.id),
  );
  const inputWithoutIds = sortedStatuses.filter(
    (s) => !s.id || !existingDbIds.has(s.id),
  );

  // Determine deleted statuses
  const inputIds = new Set(inputWithIds.map((s) => s.id));
  const deletedStatuses = existingDbStatuses.filter((s) => !inputIds.has(s.id));

  // Insert new statuses
  const insertedStatuses = [];
  if (inputWithoutIds.length > 0) {
    const rowsToInsert = inputWithoutIds.map((s, index) => ({
      scope: "workspace" as const,
      workspaceId,
      projectId: null,
      type,
      name: s.name.trim(),
      category: s.category,
      position: typeof s.position === "number" ? s.position : 100 + index,
    }));
    const inserted = await db
      .insert(schema.workflowStatusTable)
      .values(rowsToInsert)
      .returning();
    insertedStatuses.push(...inserted);
  }

  // Get kept statuses
  const keptInputStatuses = [];
  for (const s of inputWithIds) {
    const dbMatch = existingDbStatuses.find((ds) => ds.id === s.id);
    if (dbMatch) {
      keptInputStatuses.push({
        input: s,
        dbRecord: dbMatch,
      });
    }
  }

  // Determine fallback status
  const fallbackStatus =
    keptInputStatuses.find((x) => isTodoCategory(x.input.category))?.dbRecord ??
    insertedStatuses.find((x) => isTodoCategory(x.category)) ??
    keptInputStatuses[0]?.dbRecord ??
    insertedStatuses[0];

  if (deletedStatuses.length > 0) {
    const deletedIds = deletedStatuses.map((s) => s.id);

    const projectIdsSubquery = db
      .select({ id: schema.projectTable.id })
      .from(schema.projectTable)
      .where(
        and(
          eq(schema.projectTable.workspaceId, workspaceId),
          eq(schema.projectTable.applyWorkflowScheme, true),
        ),
      );

    // Check for unmapped conflicts
    const conflicts = [];
    for (const ds of deletedStatuses) {
      const isMapped = statusMappings?.some(
        (m) => m.fromStatusId === ds.id && m.toStatusId,
      );
      if (!isMapped) {
        const [taskCount] = await db
          .select({ count: sql<number>`count(*)` })
          .from(schema.taskTable)
          .where(
            and(
              eq(schema.taskTable.statusId, ds.id),
              inArray(schema.taskTable.projectId, projectIdsSubquery),
              eq(schema.taskTable.type, type),
              eq(schema.taskTable.isDeleted, false),
            ),
          );

        const count = Number(taskCount?.count ?? 0);
        if (count > 0) {
          conflicts.push({
            id: ds.id,
            name: ds.name,
            count,
          });
        }
      }
    }

    if (conflicts.length > 0) {
      throw new HTTPException(409, {
        message:
          "Some deleted workspace statuses contain tasks in inheriting projects.",
        res: new Response(
          JSON.stringify({
            error: "STATUS_DELETION_CONFLICTS_FOUND",
            conflicts,
          }),
          {
            status: 409,
            headers: { "Content-Type": "application/json" },
          },
        ),
      });
    }

    // Process explicit status mappings first
    if (statusMappings && statusMappings.length > 0) {
      for (const mapping of statusMappings) {
        if (deletedIds.includes(mapping.fromStatusId)) {
          // Find the target status to get its name
          const targetStatus = [
            ...keptInputStatuses.map((x) => x.dbRecord),
            ...insertedStatuses,
          ].find((s) => s.id === mapping.toStatusId);
          const targetName = targetStatus?.name ?? fallbackStatus?.name;

          if (mapping.toStatusId) {
            // Update tasks referencing this specific deleted status ID
            await db
              .update(schema.taskTable)
              .set({
                status: targetName,
                statusId: mapping.toStatusId,
                columnId: null,
              })
              .where(
                and(
                  eq(schema.taskTable.statusId, mapping.fromStatusId),
                  inArray(schema.taskTable.projectId, projectIdsSubquery),
                  eq(schema.taskTable.type, type),
                  eq(schema.taskTable.isDeleted, false),
                ),
              );

            // Update workflow rules referencing this specific deleted status ID
            await db
              .update(schema.workflowRuleTable)
              .set({
                statusId: mapping.toStatusId,
                columnId: null,
              })
              .where(
                and(
                  eq(schema.workflowRuleTable.statusId, mapping.fromStatusId),
                  inArray(
                    schema.workflowRuleTable.projectId,
                    projectIdsSubquery,
                  ),
                ),
              );
          }
        }
      }
    }

    // Process remaining tasks & rules that didn't have explicit mappings, using fallbackStatus
    if (fallbackStatus) {
      await db
        .update(schema.taskTable)
        .set({
          status: fallbackStatus.name,
          statusId: fallbackStatus.id,
          columnId: null,
        })
        .where(
          and(
            inArray(schema.taskTable.statusId, deletedIds),
            inArray(schema.taskTable.projectId, projectIdsSubquery),
            eq(schema.taskTable.type, type),
            eq(schema.taskTable.isDeleted, false),
          ),
        );

      await db
        .update(schema.workflowRuleTable)
        .set({
          statusId: fallbackStatus.id,
          columnId: null,
        })
        .where(
          and(
            inArray(schema.workflowRuleTable.statusId, deletedIds),
            inArray(schema.workflowRuleTable.projectId, projectIdsSubquery),
          ),
        );
    }

    // Safely delete workspace status records
    await db
      .delete(schema.workflowStatusTable)
      .where(inArray(schema.workflowStatusTable.id, deletedIds));
  }

  // Update kept statuses
  for (const item of keptInputStatuses) {
    const { input, dbRecord } = item;
    const nameChanged = dbRecord.name !== input.name.trim();

    await db
      .update(schema.workflowStatusTable)
      .set({
        name: input.name.trim(),
        category: input.category,
        position: input.position,
      })
      .where(eq(schema.workflowStatusTable.id, dbRecord.id));

    // Propagate rename to task status strings for tasks inheriting from this workspace scheme
    if (nameChanged) {
      const projectIdsSubquery = db
        .select({ id: schema.projectTable.id })
        .from(schema.projectTable)
        .where(
          and(
            eq(schema.projectTable.workspaceId, workspaceId),
            eq(schema.projectTable.applyWorkflowScheme, true),
          ),
        );

      await db
        .update(schema.taskTable)
        .set({
          status: input.name.trim(),
        })
        .where(
          and(
            eq(schema.taskTable.statusId, dbRecord.id),
            inArray(schema.taskTable.projectId, projectIdsSubquery),
            eq(schema.taskTable.type, type),
            eq(schema.taskTable.isDeleted, false),
          ),
        );
    }
  }

  // Publish project workflow updated events for all projects inheriting from this workspace scheme
  const affectedProjects = await db
    .select({ id: schema.projectTable.id })
    .from(schema.projectTable)
    .where(
      and(
        eq(schema.projectTable.workspaceId, workspaceId),
        eq(schema.projectTable.applyWorkflowScheme, true),
      ),
    );

  for (const p of affectedProjects) {
    await publishEvent("project.workflow_updated", { projectId: p.id });
  }

  return db
    .select()
    .from(schema.workflowStatusTable)
    .where(
      and(
        eq(schema.workflowStatusTable.scope, "workspace"),
        eq(schema.workflowStatusTable.workspaceId, workspaceId),
        eq(schema.workflowStatusTable.type, type),
      ),
    )
    .orderBy(asc(schema.workflowStatusTable.position));
}
