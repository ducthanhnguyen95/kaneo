import { eq } from "drizzle-orm";
import db from "../../database";
import { workflowRuleTable, workflowStatusTable } from "../../database/schema";

async function getWorkflowRules(projectId: string) {
  const rules = await db
    .select({
      id: workflowRuleTable.id,
      projectId: workflowRuleTable.projectId,
      integrationType: workflowRuleTable.integrationType,
      eventType: workflowRuleTable.eventType,
      columnId: workflowRuleTable.statusId,
      columnName: workflowStatusTable.name,
      columnSlug: workflowStatusTable.name,
      createdAt: workflowRuleTable.createdAt,
      updatedAt: workflowRuleTable.updatedAt,
    })
    .from(workflowRuleTable)
    .leftJoin(
      workflowStatusTable,
      eq(workflowRuleTable.statusId, workflowStatusTable.id),
    )
    .where(eq(workflowRuleTable.projectId, projectId));

  return rules;
}

export default getWorkflowRules;
