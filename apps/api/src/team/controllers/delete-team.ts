import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { teamTable } from "../../database/schema";

async function deleteTeam(teamId: string, _workspaceId: string) {
  const [team] = await db
    .select({ id: teamTable.id })
    .from(teamTable)
    .where(eq(teamTable.id, teamId))
    .limit(1);

  if (!team) {
    throw new HTTPException(404, { message: "Team not found" });
  }

  await db.delete(teamTable).where(eq(teamTable.id, teamId));
}

export default deleteTeam;
