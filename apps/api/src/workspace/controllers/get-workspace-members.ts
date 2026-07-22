import { and, eq, isNull, sql } from "drizzle-orm";
import db from "../../database";
import {
  projectMemberTable,
  projectTable,
  userTable,
  workspaceUserTable,
} from "../../database/schema";

async function getWorkspaceMembers(workspaceId: string) {
  const members = await db
    .select({
      id: userTable.id,
      userId: userTable.id,
      name: userTable.name,
      email: userTable.email,
      image: userTable.image,
      role: workspaceUserTable.role,
      projectCount: sql<number>`count(distinct ${projectTable.id})::int`,
    })
    .from(workspaceUserTable)
    .innerJoin(userTable, eq(workspaceUserTable.userId, userTable.id))
    .leftJoin(
      projectMemberTable,
      eq(projectMemberTable.userId, workspaceUserTable.userId),
    )
    .leftJoin(
      projectTable,
      and(
        eq(projectTable.id, projectMemberTable.projectId),
        eq(projectTable.workspaceId, workspaceId),
        isNull(projectTable.archivedAt),
      ),
    )
    .where(eq(workspaceUserTable.workspaceId, workspaceId))
    .groupBy(
      userTable.id,
      userTable.name,
      userTable.email,
      userTable.image,
      workspaceUserTable.id,
      workspaceUserTable.role,
    );

  return members;
}

export default getWorkspaceMembers;
