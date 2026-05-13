import { eq, sql } from "drizzle-orm";
import db from "../../database";
import { teamMemberTable, teamTable, userTable } from "../../database/schema";

async function listTeams(workspaceId: string) {
  const teams = await db
    .select({
      id: teamTable.id,
      name: teamTable.name,
      workspaceId: teamTable.workspaceId,
      memberCount: sql<number>`count(${teamMemberTable.id})`.as("memberCount"),
    })
    .from(teamTable)
    .leftJoin(teamMemberTable, eq(teamTable.id, teamMemberTable.teamId))
    .where(eq(teamTable.workspaceId, workspaceId))
    .groupBy(teamTable.id);

  if (teams.length === 0) return [];

  const leaderRows = await db
    .select({
      teamId: teamMemberTable.teamId,
      userId: teamMemberTable.userId,
      name: userTable.name,
    })
    .from(teamMemberTable)
    .innerJoin(userTable, eq(teamMemberTable.userId, userTable.id))
    .where(eq(teamMemberTable.role, "teamleader"));

  const leaderMap = new Map(
    leaderRows.map((r) => [r.teamId, { userId: r.userId, name: r.name }]),
  );

  return teams.map((team) => ({
    id: team.id,
    name: team.name,
    workspaceId: team.workspaceId,
    memberCount: Number(team.memberCount),
    leader: leaderMap.get(team.id) ?? null,
  }));
}

export default listTeams;
