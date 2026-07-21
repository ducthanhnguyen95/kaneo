import { and, count, eq, inArray, ne, notExists, or, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import {
  columnTable,
  projectMemberTable,
  projectTable,
  taskFollowerTable,
  taskTable,
  userTable,
  workspaceUserTable,
} from "../../database/schema";
import {
  type ProjectRole,
  requireProjectAccess,
} from "../../utils/project-access";
import { revokeProjectUserAccess } from "../../ws";
import { insertProjectMemberAudit } from "../audit";

async function removeProjectMember(
  projectId: string,
  targetUserId: string,
  currentUserId: string,
) {
  const initialAccess = await requireProjectAccess(
    currentUserId,
    projectId,
    "manage",
  );

  const removed = await db.transaction(async (tx) => {
    await tx.execute(
      sql`select ${projectTable.id} from ${projectTable} where ${projectTable.id} = ${projectId} for update`,
    );
    await requireProjectAccess(currentUserId, projectId, "manage");

    const [existing] = await tx
      .select({
        id: projectMemberTable.id,
        projectId: projectMemberTable.projectId,
        userId: projectMemberTable.userId,
        role: projectMemberTable.role,
        joinedAt: projectMemberTable.joinedAt,
        name: userTable.name,
        email: userTable.email,
        image: userTable.image,
      })
      .from(projectMemberTable)
      .innerJoin(userTable, eq(projectMemberTable.userId, userTable.id))
      .where(
        and(
          eq(projectMemberTable.projectId, projectId),
          eq(projectMemberTable.userId, targetUserId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new HTTPException(404, { message: "Project member not found" });
    }

    if (existing.role === "pm") {
      const [result] = await tx
        .select({ value: count() })
        .from(projectMemberTable)
        .where(
          and(
            eq(projectMemberTable.projectId, projectId),
            eq(projectMemberTable.role, "pm"),
          ),
        );

      if ((result?.value ?? 0) <= 1) {
        throw new HTTPException(409, {
          message: "Assign another PM before removing the last PM",
        });
      }
    }

    const [workspaceMembership] = await tx
      .select({ role: workspaceUserTable.role })
      .from(workspaceUserTable)
      .where(
        and(
          eq(workspaceUserTable.workspaceId, initialAccess.workspaceId),
          eq(workspaceUserTable.userId, targetUserId),
        ),
      )
      .limit(1);
    const accessRevoked =
      workspaceMembership?.role !== "owner" &&
      workspaceMembership?.role !== "admin";

    if (accessRevoked) {
      await tx
        .update(taskTable)
        .set({ userId: null })
        .where(
          and(
            eq(taskTable.projectId, projectId),
            eq(taskTable.userId, targetUserId),
            eq(taskTable.isDeleted, false),
            ne(taskTable.status, "archived"),
            notExists(
              tx
                .select({ id: columnTable.id })
                .from(columnTable)
                .where(
                  and(
                    eq(columnTable.projectId, taskTable.projectId),
                    eq(columnTable.isFinal, true),
                    or(
                      eq(columnTable.id, taskTable.columnId),
                      eq(columnTable.slug, taskTable.status),
                    ),
                  ),
                ),
            ),
          ),
        );

      await tx
        .delete(taskFollowerTable)
        .where(
          and(
            eq(taskFollowerTable.userId, targetUserId),
            inArray(
              taskFollowerTable.taskId,
              tx
                .select({ id: taskTable.id })
                .from(taskTable)
                .where(eq(taskTable.projectId, projectId)),
            ),
          ),
        );
    }

    await insertProjectMemberAudit(tx, {
      action: "project.member_removed",
      projectId,
      actorUserId: currentUserId,
      targetUserId,
      entityId: existing.id,
      oldRole: existing.role as ProjectRole,
      newRole: null,
      snapshot: existing,
    });

    await tx
      .delete(projectMemberTable)
      .where(eq(projectMemberTable.id, existing.id));

    return { member: existing, accessRevoked };
  });

  if (removed.accessRevoked) {
    revokeProjectUserAccess(projectId, targetUserId);
  }

  return { success: true as const, accessRevoked: removed.accessRevoked };
}

export default removeProjectMember;
