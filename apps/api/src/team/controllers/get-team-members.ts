import { eq } from "drizzle-orm";
import db from "../../database";
import { teamMemberTable, userTable } from "../../database/schema";

async function getTeamMembers(teamId: string) {
  const members = await db
    .select({
      id: teamMemberTable.id,
      userId: teamMemberTable.userId,
      teamId: teamMemberTable.teamId,
      role: teamMemberTable.role,
      user: {
        name: userTable.name,
        email: userTable.email,
        image: userTable.image,
      },
    })
    .from(teamMemberTable)
    .innerJoin(userTable, eq(teamMemberTable.userId, userTable.id))
    .where(eq(teamMemberTable.teamId, teamId));

  return members;
}

export default getTeamMembers;
