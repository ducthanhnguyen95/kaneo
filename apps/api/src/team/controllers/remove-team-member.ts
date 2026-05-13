import { and, eq } from "drizzle-orm";
import db from "../../database";
import { teamMemberTable } from "../../database/schema";

async function removeTeamMember(teamId: string, userId: string) {
  await db
    .delete(teamMemberTable)
    .where(
      and(
        eq(teamMemberTable.teamId, teamId),
        eq(teamMemberTable.userId, userId),
      ),
    );
}

export default removeTeamMember;
