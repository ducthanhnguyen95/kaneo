import { and, asc, desc, eq, inArray, notExists } from "drizzle-orm";
import db from "../database";
import {
  projectMemberTable,
  projectTable,
  teamMemberTable,
  teamTable,
  userTable,
  workspaceUserTable,
} from "../database/schema";
import type { ProjectRole } from "../utils/project-access";

export type ProjectMemberView = {
  id: string;
  projectId: string;
  userId: string;
  role: ProjectRole;
  joinedAt: Date;
  name: string;
  email: string;
  image: string | null;
  teams: Array<{ id: string; name: string }>;
};

export type AvailableProjectMember = {
  userId: string;
  name: string;
  email: string;
  image: string | null;
  teams: Array<{ id: string; name: string }>;
};

export async function listProjectMemberViews(
  projectId: string,
  userIds?: string[],
): Promise<ProjectMemberView[]> {
  if (userIds && userIds.length === 0) return [];

  const rows = await db
    .select({
      id: projectMemberTable.id,
      projectId: projectMemberTable.projectId,
      userId: projectMemberTable.userId,
      role: projectMemberTable.role,
      joinedAt: projectMemberTable.joinedAt,
      name: userTable.name,
      email: userTable.email,
      image: userTable.image,
      teamId: teamTable.id,
      teamName: teamTable.name,
    })
    .from(projectMemberTable)
    .innerJoin(userTable, eq(projectMemberTable.userId, userTable.id))
    .innerJoin(projectTable, eq(projectMemberTable.projectId, projectTable.id))
    .leftJoin(teamMemberTable, eq(teamMemberTable.userId, userTable.id))
    .leftJoin(
      teamTable,
      and(
        eq(teamTable.id, teamMemberTable.teamId),
        eq(teamTable.workspaceId, projectTable.workspaceId),
      ),
    )
    .where(
      userIds
        ? and(
            eq(projectMemberTable.projectId, projectId),
            inArray(projectMemberTable.userId, userIds),
          )
        : eq(projectMemberTable.projectId, projectId),
    )
    .orderBy(
      desc(projectMemberTable.role),
      asc(userTable.name),
      asc(teamTable.name),
    );

  const members = new Map<string, ProjectMemberView>();
  for (const row of rows) {
    let member = members.get(row.id);
    if (!member) {
      member = {
        id: row.id,
        projectId: row.projectId,
        userId: row.userId,
        role: row.role as ProjectRole,
        joinedAt: row.joinedAt,
        name: row.name,
        email: row.email,
        image: row.image,
        teams: [],
      };
      members.set(row.id, member);
    }

    if (
      row.teamId &&
      row.teamName &&
      !member.teams.some((team) => team.id === row.teamId)
    ) {
      member.teams.push({ id: row.teamId, name: row.teamName });
    }
  }

  return Array.from(members.values());
}

export async function listAvailableProjectMembers(
  projectId: string,
  workspaceId: string,
): Promise<AvailableProjectMember[]> {
  const rows = await db
    .select({
      userId: userTable.id,
      name: userTable.name,
      email: userTable.email,
      image: userTable.image,
      teamId: teamTable.id,
      teamName: teamTable.name,
    })
    .from(workspaceUserTable)
    .innerJoin(userTable, eq(workspaceUserTable.userId, userTable.id))
    .leftJoin(teamMemberTable, eq(teamMemberTable.userId, userTable.id))
    .leftJoin(
      teamTable,
      and(
        eq(teamTable.id, teamMemberTable.teamId),
        eq(teamTable.workspaceId, workspaceId),
      ),
    )
    .where(
      and(
        eq(workspaceUserTable.workspaceId, workspaceId),
        notExists(
          db
            .select({ id: projectMemberTable.id })
            .from(projectMemberTable)
            .where(
              and(
                eq(projectMemberTable.projectId, projectId),
                eq(projectMemberTable.userId, workspaceUserTable.userId),
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(userTable.name), asc(teamTable.name));

  const members = new Map<string, AvailableProjectMember>();
  for (const row of rows) {
    let member = members.get(row.userId);
    if (!member) {
      member = {
        userId: row.userId,
        name: row.name,
        email: row.email,
        image: row.image,
        teams: [],
      };
      members.set(row.userId, member);
    }

    if (
      row.teamId &&
      row.teamName &&
      !member.teams.some((team) => team.id === row.teamId)
    ) {
      member.teams.push({ id: row.teamId, name: row.teamName });
    }
  }

  return Array.from(members.values());
}
