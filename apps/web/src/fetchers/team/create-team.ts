import { client } from "@kaneo/libs";
import type { Team } from "@/types/team";

export type CreateTeamRequest = {
  workspaceId: string;
  name: string;
};

async function createTeam({
  workspaceId,
  name,
}: CreateTeamRequest): Promise<Team> {
  const response = await client.team.$post({
    query: { workspaceId },
    json: { name },
  });

  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(
      (error as { message?: string } | null)?.message ??
        "Failed to create team",
    );
  }

  return response.json() as Promise<Team>;
}

export default createTeam;
