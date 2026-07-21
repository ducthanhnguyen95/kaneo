import { and, asc, count, eq, inArray, ne, notExists, sql } from "drizzle-orm";
import db from "../database";
import {
  columnTable,
  projectMemberTable,
  projectTable,
  taskFollowerTable,
  taskTable,
  workspaceUserTable,
} from "../database/schema";
import { revokeProjectUserAccess } from "../ws";

/**
 * Remove all project-level access before a user leaves a workspace. Orphaned
 * projects are handed to another workspace owner (or admin as a corruption
 * fallback), and only unfinished assignments are cleared.
 *
 * This is called by the Better Auth member delete hook, which covers both the
 * admin remove-member flow and direct membership deletion/leave paths.
 */
export async function offboardWorkspaceMember(
  workspaceId: string,
  userId: string,
): Promise<void> {
  const revokedProjectIds = await db.transaction(async (tx) => {
    const projects = await tx
      .select({ id: projectTable.id })
      .from(projectTable)
      .where(eq(projectTable.workspaceId, workspaceId));
    const projectIds = projects.map((project) => project.id);

    if (projectIds.length === 0) return [];

    for (const projectId of projectIds) {
      await tx.execute(
        sql`select ${projectTable.id} from ${projectTable} where ${projectTable.id} = ${projectId} for update`,
      );
    }

    const targetMemberships = await tx
      .select({
        projectId: projectMemberTable.projectId,
        role: projectMemberTable.role,
      })
      .from(projectMemberTable)
      .where(
        and(
          eq(projectMemberTable.userId, userId),
          inArray(projectMemberTable.projectId, projectIds),
        ),
      );

    const targetPmProjectIds = targetMemberships
      .filter((membership) => membership.role === "pm")
      .map((membership) => membership.projectId);

    if (targetPmProjectIds.length > 0) {
      const pmCounts = await tx
        .select({
          projectId: projectMemberTable.projectId,
          value: count(),
        })
        .from(projectMemberTable)
        .where(
          and(
            eq(projectMemberTable.role, "pm"),
            inArray(projectMemberTable.projectId, targetPmProjectIds),
          ),
        )
        .groupBy(projectMemberTable.projectId);
      const solePmProjectIds = pmCounts
        .filter((result) => Number(result.value) <= 1)
        .map((result) => result.projectId);

      if (solePmProjectIds.length > 0) {
        const [fallback] = await tx
          .select({ userId: workspaceUserTable.userId })
          .from(workspaceUserTable)
          .where(
            and(
              eq(workspaceUserTable.workspaceId, workspaceId),
              ne(workspaceUserTable.userId, userId),
              inArray(workspaceUserTable.role, ["owner", "admin"]),
            ),
          )
          .orderBy(
            asc(
              sql`case when ${workspaceUserTable.role} = 'owner' then 0 else 1 end`,
            ),
          )
          .limit(1);

        if (!fallback) {
          throw new Error(
            "Assign another workspace owner or project PM before removing this member",
          );
        }

        await tx
          .insert(projectMemberTable)
          .values(
            solePmProjectIds.map((projectId) => ({
              projectId,
              userId: fallback.userId,
              role: "pm",
            })),
          )
          .onConflictDoUpdate({
            target: [projectMemberTable.projectId, projectMemberTable.userId],
            set: { role: "pm" },
          });
      }
    }

    await tx
      .delete(projectMemberTable)
      .where(
        and(
          eq(projectMemberTable.userId, userId),
          inArray(projectMemberTable.projectId, projectIds),
        ),
      );

    await tx
      .update(taskTable)
      .set({ userId: null })
      .where(
        and(
          eq(taskTable.userId, userId),
          inArray(taskTable.projectId, projectIds),
          eq(taskTable.isDeleted, false),
          ne(taskTable.status, "archived"),
          notExists(
            tx
              .select({ id: columnTable.id })
              .from(columnTable)
              .where(
                and(
                  eq(columnTable.id, taskTable.columnId),
                  eq(columnTable.isFinal, true),
                ),
              ),
          ),
        ),
      );

    await tx
      .delete(taskFollowerTable)
      .where(
        and(
          eq(taskFollowerTable.userId, userId),
          inArray(
            taskFollowerTable.taskId,
            tx
              .select({ id: taskTable.id })
              .from(taskTable)
              .where(inArray(taskTable.projectId, projectIds)),
          ),
        ),
      );

    return targetMemberships.map((membership) => membership.projectId);
  });

  for (const projectId of revokedProjectIds) {
    revokeProjectUserAccess(projectId, userId);
  }
}
