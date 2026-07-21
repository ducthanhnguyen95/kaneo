import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../database";
import {
  projectMemberTable,
  projectTable,
  workspaceUserTable,
} from "../database/schema";

export const PROJECT_ROLES = ["pm", "member"] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];
export type ProjectPermission = "view" | "manage";

export type ProjectAccess = {
  projectId: string;
  workspaceId: string;
  workspaceRole: string;
  projectRole: ProjectRole | null;
  isWorkspaceAdmin: boolean;
  canView: boolean;
  canManage: boolean;
};

function normalizeProjectRole(role: string | null): ProjectRole | null {
  return role === "pm" || role === "member" ? role : null;
}

export async function getProjectAccess(
  userId: string,
  projectId: string,
): Promise<ProjectAccess> {
  const [row] = await db
    .select({
      projectId: projectTable.id,
      workspaceId: projectTable.workspaceId,
      workspaceRole: workspaceUserTable.role,
      projectRole: projectMemberTable.role,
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
    .where(eq(projectTable.id, projectId))
    .limit(1);

  if (!row) {
    throw new HTTPException(404, { message: "Project not found" });
  }

  if (!row.workspaceRole) {
    throw new HTTPException(403, {
      message: "You do not have access to this workspace",
    });
  }

  const projectRole = normalizeProjectRole(row.projectRole);
  const isWorkspaceAdmin =
    row.workspaceRole === "owner" || row.workspaceRole === "admin";

  return {
    projectId: row.projectId,
    workspaceId: row.workspaceId,
    workspaceRole: row.workspaceRole,
    projectRole,
    isWorkspaceAdmin,
    canView: isWorkspaceAdmin || projectRole !== null,
    canManage: isWorkspaceAdmin || projectRole === "pm",
  };
}

export async function requireProjectAccess(
  userId: string,
  projectId: string,
  permission: ProjectPermission = "view",
): Promise<ProjectAccess> {
  const access = await getProjectAccess(userId, projectId);
  const allowed = permission === "manage" ? access.canManage : access.canView;

  if (!allowed) {
    throw new HTTPException(403, {
      message: "You do not have permission to access this project",
    });
  }

  return access;
}
