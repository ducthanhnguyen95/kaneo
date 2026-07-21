import { and, count, eq, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { projectMemberTable, projectTable } from "../../database/schema";
import {
  type ProjectRole,
  requireProjectAccess,
} from "../../utils/project-access";
import { insertProjectMemberAudit } from "../audit";
import { listProjectMemberViews } from "../service";

async function updateProjectMemberRole(
  projectId: string,
  targetUserId: string,
  role: ProjectRole,
  currentUserId: string,
) {
  await requireProjectAccess(currentUserId, projectId, "manage");

  await db.transaction(async (tx) => {
    await tx.execute(
      sql`select ${projectTable.id} from ${projectTable} where ${projectTable.id} = ${projectId} for update`,
    );
    await requireProjectAccess(currentUserId, projectId, "manage");

    const [existing] = await tx
      .select({
        id: projectMemberTable.id,
        role: projectMemberTable.role,
      })
      .from(projectMemberTable)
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

    if (existing.role === role) {
      return { previousRole: existing.role, changed: false };
    }

    if (existing.role === "pm" && role === "member") {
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
          message: "Assign another PM before changing the last PM's role",
        });
      }
    }

    await tx
      .update(projectMemberTable)
      .set({ role })
      .where(eq(projectMemberTable.id, existing.id));

    await insertProjectMemberAudit(tx, {
      action: "project.member_role_changed",
      projectId,
      actorUserId: currentUserId,
      targetUserId,
      entityId: existing.id,
      oldRole: existing.role as ProjectRole,
      newRole: role,
      snapshot: {
        id: existing.id,
        projectId,
        userId: targetUserId,
        role,
      },
    });

    return { previousRole: existing.role, changed: true };
  });

  const [member] = await listProjectMemberViews(projectId, [targetUserId]);
  if (!member) {
    throw new HTTPException(404, { message: "Project member not found" });
  }

  return member;
}

export default updateProjectMemberRole;
