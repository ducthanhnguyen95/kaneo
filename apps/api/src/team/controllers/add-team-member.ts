import { createId } from "@paralleldrive/cuid2";
import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { teamMemberTable } from "../../database/schema";

async function addTeamMember(teamId: string, userId: string) {
  const [existing] = await db
    .select({ id: teamMemberTable.id })
    .from(teamMemberTable)
    .where(
      and(
        eq(teamMemberTable.teamId, teamId),
        eq(teamMemberTable.userId, userId),
      ),
    )
    .limit(1);

  if (existing) {
    throw new HTTPException(409, {
      message: "User is already a member of this team",
    });
  }

  const [member] = await db
    .insert(teamMemberTable)
    .values({ id: createId(), teamId, userId, role: null })
    .returning();

  return member;
}

export default addTeamMember;
