import { and, eq } from "drizzle-orm";
import db from "../../database";
import { teamMemberTable } from "../../database/schema";

async function setTeamMemberRole(
  teamId: string,
  userId: string,
  role: "teamleader" | null,
) {
  await db.transaction(async (tx) => {
    if (role === "teamleader") {
      await tx
        .update(teamMemberTable)
        .set({ role: null })
        .where(
          and(
            eq(teamMemberTable.teamId, teamId),
            eq(teamMemberTable.role, "teamleader"),
          ),
        );
    }

    await tx
      .update(teamMemberTable)
      .set({ role })
      .where(
        and(
          eq(teamMemberTable.teamId, teamId),
          eq(teamMemberTable.userId, userId),
        ),
      );
  });
}

export default setTeamMemberRole;
