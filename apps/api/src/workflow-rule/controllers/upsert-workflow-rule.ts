import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import {
  projectTable,
  workflowRuleTable,
  workflowStatusTable,
} from "../../database/schema";

async function upsertWorkflowRule({
  projectId,
  integrationType,
  eventType,
  statusId,
}: {
  projectId: string;
  integrationType: string;
  eventType: string;
  statusId: string;
}) {
  const [project] = await db
    .select()
    .from(projectTable)
    .where(eq(projectTable.id, projectId))
    .limit(1);

  if (!project) {
    throw new HTTPException(404, {
      message: "Project not found",
    });
  }

  const targetStatus = await db.query.workflowStatusTable.findFirst({
    where: and(
      eq(workflowStatusTable.id, statusId),
      project.applyWorkflowScheme
        ? eq(workflowStatusTable.workspaceId, project.workspaceId)
        : eq(workflowStatusTable.projectId, projectId),
    ),
  });

  if (!targetStatus) {
    throw new HTTPException(400, {
      message:
        "Status does not belong to the provided project/workspace workflow scheme",
    });
  }

  const existing = await db.query.workflowRuleTable.findFirst({
    where: and(
      eq(workflowRuleTable.projectId, projectId),
      eq(workflowRuleTable.integrationType, integrationType),
      eq(workflowRuleTable.eventType, eventType),
    ),
  });

  if (existing) {
    const [updated] = await db
      .update(workflowRuleTable)
      .set({ statusId, columnId: null })
      .where(eq(workflowRuleTable.id, existing.id))
      .returning();

    if (!updated) {
      throw new HTTPException(500, {
        message: "Failed to update workflow rule",
      });
    }

    return updated;
  }

  const [created] = await db
    .insert(workflowRuleTable)
    .values({
      projectId,
      integrationType,
      eventType,
      statusId,
      columnId: null,
    })
    .returning();

  if (!created) {
    throw new HTTPException(500, {
      message: "Failed to create workflow rule",
    });
  }

  return created;
}

export default upsertWorkflowRule;
