import { and, eq } from "drizzle-orm";
import db from "../../../database";
import {
  projectTable,
  workflowRuleTable,
  workflowStatusTable,
} from "../../../database/schema";

async function getProjectStatusNames(projectId: string): Promise<string[]> {
  const [project] = await db
    .select()
    .from(projectTable)
    .where(eq(projectTable.id, projectId))
    .limit(1);

  if (!project) return [];

  let statuses = [];
  if (project.applyWorkflowScheme) {
    statuses = await db
      .select({ name: workflowStatusTable.name })
      .from(workflowStatusTable)
      .where(
        and(
          eq(workflowStatusTable.scope, "workspace"),
          eq(workflowStatusTable.workspaceId, project.workspaceId),
        ),
      );
  } else {
    statuses = await db
      .select({ name: workflowStatusTable.name })
      .from(workflowStatusTable)
      .where(
        and(
          eq(workflowStatusTable.scope, "project"),
          eq(workflowStatusTable.projectId, projectId),
        ),
      );
  }

  return Array.from(new Set(statuses.map((s) => s.name)));
}

export async function resolveTargetStatus(
  projectId: string,
  eventType: string,
  fallbackStatus: string,
): Promise<string> {
  const rule = await db.query.workflowRuleTable.findFirst({
    where: and(
      eq(workflowRuleTable.projectId, projectId),
      eq(workflowRuleTable.integrationType, "github"),
      eq(workflowRuleTable.eventType, eventType),
    ),
  });

  if (rule && rule.statusId) {
    const statusRow = await db.query.workflowStatusTable.findFirst({
      where: eq(workflowStatusTable.id, rule.statusId),
    });
    if (statusRow) {
      return statusRow.name;
    }
  }

  const statusNames = await getProjectStatusNames(projectId);
  const matchingFallback = statusNames.find(
    (name) => name.trim().toLowerCase() === fallbackStatus.trim().toLowerCase(),
  );

  return matchingFallback ?? statusNames[0] ?? fallbackStatus;
}
