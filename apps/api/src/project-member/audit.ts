import { eq, inArray } from "drizzle-orm";
import type db from "../database";
import {
  auditLogTable,
  projectTable,
  userTable,
  workspaceTable,
} from "../database/schema";
import type { ProjectRole } from "../utils/project-access";

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

type ProjectMemberAuditInput = {
  action:
    | "project.member_added"
    | "project.member_removed"
    | "project.member_role_changed";
  projectId: string;
  actorUserId: string;
  targetUserId: string;
  entityId: string;
  oldRole: ProjectRole | null;
  newRole: ProjectRole | null;
  snapshot: Record<string, unknown>;
};

/**
 * Membership changes and their audit entry must commit or roll back together.
 * The generic event bus is intentionally not used here because its listeners
 * run asynchronously after the mutation has already committed.
 */
export async function insertProjectMemberAudit(
  tx: DbTransaction,
  input: ProjectMemberAuditInput,
) {
  const [context] = await tx
    .select({
      workspaceId: projectTable.workspaceId,
      workspaceName: workspaceTable.name,
      projectName: projectTable.name,
    })
    .from(projectTable)
    .innerJoin(workspaceTable, eq(projectTable.workspaceId, workspaceTable.id))
    .where(eq(projectTable.id, input.projectId))
    .limit(1);

  if (!context) {
    throw new Error("Cannot audit membership for a missing project");
  }

  const users = await tx
    .select({ id: userTable.id, name: userTable.name, email: userTable.email })
    .from(userTable)
    .where(inArray(userTable.id, [input.actorUserId, input.targetUserId]));
  const actor = users.find((user) => user.id === input.actorUserId);
  const target = users.find((user) => user.id === input.targetUserId);

  if (!actor || !target) {
    throw new Error("Cannot audit membership for a missing user");
  }

  await tx.insert(auditLogTable).values({
    workspaceId: context.workspaceId,
    workspaceName: context.workspaceName,
    projectId: input.projectId,
    projectName: context.projectName,
    userId: actor.id,
    userName: actor.name,
    userEmail: actor.email,
    action: input.action,
    entityType: "project",
    entityId: input.entityId,
    entityName: target.name,
    changes: [
      {
        field: "role",
        oldValue: input.oldRole,
        newValue: input.newRole,
      },
    ],
    snapshot: input.snapshot,
    createdAt: new Date(),
  });
}
