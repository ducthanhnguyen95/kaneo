import { and, eq, exists, inArray, or } from "drizzle-orm";
import db from "../database";
import {
  projectMemberTable,
  projectTable,
  workspaceUserTable,
} from "../database/schema";

/** SQL predicate for rows joined to projectTable. */
export function visibleProjectCondition(userId: string) {
  return or(
    exists(
      db
        .select({ id: projectMemberTable.id })
        .from(projectMemberTable)
        .where(
          and(
            eq(projectMemberTable.projectId, projectTable.id),
            eq(projectMemberTable.userId, userId),
          ),
        ),
    ),
    exists(
      db
        .select({ id: workspaceUserTable.id })
        .from(workspaceUserTable)
        .where(
          and(
            eq(workspaceUserTable.workspaceId, projectTable.workspaceId),
            eq(workspaceUserTable.userId, userId),
            inArray(workspaceUserTable.role, ["owner", "admin"]),
          ),
        ),
    ),
  );
}
