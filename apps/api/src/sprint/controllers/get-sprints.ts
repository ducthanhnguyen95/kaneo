import { desc, eq, sql } from "drizzle-orm";
import db from "../../database";
import { sprintTable } from "../../database/schema";

async function getSprints(projectId: string) {
  // BR-01 / AC-02: sprint blocks stack newest-on-top. Active sprint comes
  // first, then planned sprints (most recently created first), then completed.
  const sprints = await db
    .select()
    .from(sprintTable)
    .where(eq(sprintTable.projectId, projectId))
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
