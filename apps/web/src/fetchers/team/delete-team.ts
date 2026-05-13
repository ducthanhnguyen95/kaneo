import { client } from "@kaneo/libs";

export type DeleteTeamRequest = {
  teamId: string;
  workspaceId: string;
};

async function deleteTeam({ teamId, workspaceId }: DeleteTeamRequest) {
  const response = await client.team[":teamId"].$delete({
    param: { teamId },
    query: { workspaceId },
  });

  if (!response.ok) {
    throw new Error("Failed to delete team");
  }

  return response.json();
}

export default deleteTeam;
