import { and, eq } from "drizzle-orm";
import db from "../database";
import {
  projectMemberTable,
  projectTable,
  workspaceUserTable,
} from "../database/schema";
import { revokeProjectUserAccess } from "../ws";

/**
 * Reconcile open project sockets after a workspace membership is removed or
 * its role changes. Database triggers perform the transactional data cleanup;
 * this function is deliberately limited to post-commit realtime revocation.
 */
export async function revokeInaccessibleWorkspaceProjectAccess(
  workspaceId: string,
  userId: string,
): Promise<void> {
  const projects = await db
    .select({
      projectId: projectTable.id,
      workspaceRole: workspaceUserTable.role,
      membershipId: projectMemberTable.id,
    })
    .from(projectTable)
    .leftJoin(
      workspaceUserTable,
      and(
        eq(workspaceUserTable.workspaceId, projectTable.workspaceId),
        eq(workspaceUserTable.userId, userId),
      ),
    )
    .leftJoin(
      projectMemberTable,
      and(
        eq(projectMemberTable.projectId, projectTable.id),
        eq(projectMemberTable.userId, userId),
      ),
    )
    .where(eq(projectTable.workspaceId, workspaceId));

  for (const project of projects) {
    const hasWorkspaceOverride =
      project.workspaceRole === "owner" || project.workspaceRole === "admin";
    if (!hasWorkspaceOverride && !project.membershipId) {
      revokeProjectUserAccess(project.projectId, userId);
    }
  }
}
