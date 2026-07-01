import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import db from "../../database";
import { sprintTable } from "../../database/schema";

async function getSprints(projectId: string, statuses?: string[]) {
  const conditions = [
    eq(sprintTable.projectId, projectId),
    isNull(sprintTable.deletedAt),
  ];
  if (statuses && statuses.length > 0) {
    conditions.push(inArray(sprintTable.status, statuses));
  }

  const sprints = await db
    .select()
    .from(sprintTable)
    .where(and(...conditions))
    .orderBy(
      sql`CASE ${sprintTable.status}
        WHEN 'active' THEN 0
        WHEN 'planned' THEN 1
        WHEN 'completed' THEN 2
        ELSE 3
      END`,
      desc(sprintTable.createdAt),
    );

  return sprints;
}

export default getSprints;
