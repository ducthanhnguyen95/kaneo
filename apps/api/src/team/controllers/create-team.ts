import { createId } from "@paralleldrive/cuid2";
import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { teamTable, workspaceUserTable } from "../../database/schema";

async function createTeam(workspaceId: string, name: string, userId: string) {
  const trimmedName = name.trim();

  if (!trimmedName) {
    throw new HTTPException(400, { message: "Team name is required" });
  }

  const [member] = await db
    .select({ role: workspaceUserTable.role })
    .from(workspaceUserTable)
    .where(
      and(
        eq(workspaceUserTable.userId, userId),
        eq(workspaceUserTable.workspaceId, workspaceId),
      ),
    )
    .limit(1);

  if (member?.role !== "owner") {
    throw new HTTPException(403, {
      message: "Only workspace owners can create teams",
    });
  }

  const [team] = await db
    .insert(teamTable)
    .values({
      id: createId(),
      name: trimmedName,
      workspaceId,
      createdAt: new Date(),
    })
    .returning();

  return {
    id: team.id,
    name: team.name,
    workspaceId: team.workspaceId,
    memberCount: 0,
    leader: null,
  };
}

export default createTeam;
