import { client } from "@kaneo/libs";
import type { Team } from "@/types/team";

export type GetTeamsRequest = {
  workspaceId: string;
};

async function getTeams({ workspaceId }: GetTeamsRequest): Promise<Team[]> {
  const response = await client.team.$get({
    query: { workspaceId },
  });

  if (!response.ok) {
    throw new Error("Failed to fetch teams");
  }

  return response.json() as Promise<Team[]>;
}

export default getTeams;
