import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import * as schema from "../../database/schema";
import { publishEvent } from "../../events";
import type { StatusInput } from "./update-workspace-workflow";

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

export async function updateProjectWorkflow(
  projectId: string,
  type: string,
  statuses: StatusInput[],
  statusMappings?: Array<{ fromStatusId: string; toStatusId: string }>,
) {
  const [project] = await db
    .select()
    .from(schema.projectTable)
    .where(eq(schema.projectTable.id, projectId))
    .limit(1);

  if (!project) {
    throw new HTTPException(404, { message: "Project not found" });
  }

  if (project.applyWorkflowScheme) {
    throw new HTTPException(400, {
      message:
        "Cannot edit project workflow while 'Apply Workflow Scheme' is enabled.",
    });
  }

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

  // Fetch current database statuses for this project and type
  const existingDbStatuses = await db
    .select()
    .from(schema.workflowStatusTable)
    .where(
      and(
        eq(schema.workflowStatusTable.scope, "project"),
        eq(schema.workflowStatusTable.projectId, projectId),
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
      scope: "project" as const,
      workspaceId: null,
      projectId,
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

  // Determine fallback status for deleted ones
  const fallbackStatus =
    keptInputStatuses.find((x) => isTodoCategory(x.input.category))?.dbRecord ??
    insertedStatuses.find((x) => isTodoCategory(x.category)) ??
    keptInputStatuses[0]?.dbRecord ??
    insertedStatuses[0];

  if (deletedStatuses.length > 0) {
    const deletedIds = deletedStatuses.map((s) => s.id);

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
              eq(schema.taskTable.projectId, projectId),
              eq(schema.taskTable.type, type),
              eq(schema.taskTable.statusId, ds.id),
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
        message: "Some deleted statuses contain tasks.",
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
                  eq(schema.taskTable.projectId, projectId),
                  eq(schema.taskTable.type, type),
                  eq(schema.taskTable.statusId, mapping.fromStatusId),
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
                  eq(schema.workflowRuleTable.projectId, projectId),
                  eq(schema.workflowRuleTable.statusId, mapping.fromStatusId),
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
            eq(schema.taskTable.projectId, projectId),
            eq(schema.taskTable.type, type),
            inArray(schema.taskTable.statusId, deletedIds),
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
            eq(schema.workflowRuleTable.projectId, projectId),
            inArray(schema.workflowRuleTable.statusId, deletedIds),
          ),
        );
    }

    // Safely delete statuses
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

    // Propagate rename to task status strings
    if (nameChanged) {
      await db
        .update(schema.taskTable)
        .set({ status: input.name.trim() })
        .where(
          and(
            eq(schema.taskTable.projectId, projectId),
            eq(schema.taskTable.type, type),
            eq(schema.taskTable.statusId, dbRecord.id),
          ),
        );
    }
  }

  // Publish project workflow updated event for real-time sync
  await publishEvent("project.workflow_updated", { projectId });

  return db
    .select()
    .from(schema.workflowStatusTable)
    .where(
      and(
        eq(schema.workflowStatusTable.scope, "project"),
        eq(schema.workflowStatusTable.projectId, projectId),
        eq(schema.workflowStatusTable.type, type),
      ),
    )
    .orderBy(asc(schema.workflowStatusTable.position));
}
