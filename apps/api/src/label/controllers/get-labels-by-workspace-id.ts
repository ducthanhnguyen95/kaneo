import { and, eq, isNull, or } from "drizzle-orm";
import db from "../../database";
import { labelTable, projectTable, taskTable } from "../../database/schema";
import { visibleProjectCondition } from "../../utils/project-visibility";

function getLabelsByWorkspaceId(
  workspaceId: string,
  userId: string,
  isSystemBot = false,
) {
  const query = db
    .select()
    .from(labelTable)
    .leftJoin(taskTable, eq(labelTable.taskId, taskTable.id))
    .leftJoin(projectTable, eq(taskTable.projectId, projectTable.id));

  if (isSystemBot) {
    return query
      .where(eq(labelTable.workspaceId, workspaceId))
      .then((rows) => rows.map(({ label }) => label));
  }

  return query
    .where(
      and(
        eq(labelTable.workspaceId, workspaceId),
        or(isNull(labelTable.taskId), visibleProjectCondition(userId)),
      ),
    )
    .then((rows) => rows.map(({ label }) => label));
}

export default getLabelsByWorkspaceId;
