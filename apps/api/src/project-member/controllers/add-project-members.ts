import { createId } from "@paralleldrive/cuid2";
import { and, eq, inArray, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import {
  projectMemberTable,
  projectTable,
  workspaceUserTable,
} from "../../database/schema";
import { ApiDomainError } from "../../utils/api-domain-error";
import { requireProjectAccess } from "../../utils/project-access";
import { insertProjectMemberAudit } from "../audit";
import { listProjectMemberViews } from "../service";

async function addProjectMembers(
  projectId: string,
  userIds: string[],
  currentUserId: string,
) {
  const uniqueUserIds = Array.from(new Set(userIds));
  if (uniqueUserIds.length === 0) {
    throw new HTTPException(400, {
      message: "Select at least one member to add",
    });
  }

  const access = await requireProjectAccess(currentUserId, projectId, "manage");

  const inserted = await db.transaction(async (tx) => {
    await tx.execute(
      sql`select ${projectTable.id} from ${projectTable} where ${projectTable.id} = ${projectId} for update`,
    );
    await requireProjectAccess(currentUserId, projectId, "manage");

    const workspaceMembers = await tx
      .select({ userId: workspaceUserTable.userId })
      .from(workspaceUserTable)
      .where(
        and(
          eq(workspaceUserTable.workspaceId, access.workspaceId),
          inArray(workspaceUserTable.userId, uniqueUserIds),
        ),
      )
      .for("update");

    const validUserIds = new Set(
      workspaceMembers.map((member) => member.userId),
    );
    const invalidUserIds = uniqueUserIds.filter(
      (userId) => !validUserIds.has(userId),
    );

    if (invalidUserIds.length > 0) {
      throw new ApiDomainError("PROJECT_MEMBER_WORKSPACE_MISMATCH");
    }

    const addedMemberships = await tx
      .insert(projectMemberTable)
      .values(
        uniqueUserIds.map((userId) => ({
          id: createId(),
          projectId,
          userId,
          role: "member",
        })),
      )
      .onConflictDoNothing({
        target: [projectMemberTable.projectId, projectMemberTable.userId],
      })
      .returning({
        id: projectMemberTable.id,
        projectId: projectMemberTable.projectId,
        userId: projectMemberTable.userId,
        role: projectMemberTable.role,
        joinedAt: projectMemberTable.joinedAt,
      });

    for (const member of addedMemberships) {
      await insertProjectMemberAudit(tx, {
        action: "project.member_added",
        projectId,
        actorUserId: currentUserId,
        targetUserId: member.userId,
        entityId: member.id,
        oldRole: null,
        newRole: "member",
        snapshot: member,
      });
    }

    return addedMemberships;
  });

  const added = await listProjectMemberViews(
    projectId,
    inserted.map((member) => member.userId),
  );

  return { added };
}

export default addProjectMembers;
