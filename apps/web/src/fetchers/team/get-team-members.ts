import { client } from "@kaneo/libs";
import type { TeamMember } from "@/types/team";

export type GetTeamMembersRequest = {
  teamId: string;
  workspaceId: string;
};

async function getTeamMembers({
  teamId,
  workspaceId,
}: GetTeamMembersRequest): Promise<TeamMember[]> {
  const response = await client.team[":teamId"].members.$get({
    param: { teamId },
    query: { workspaceId },
  });

  if (!response.ok) {
    throw new Error("Failed to fetch team members");
  }

  return response.json() as Promise<TeamMember[]>;
}

export default getTeamMembers;
