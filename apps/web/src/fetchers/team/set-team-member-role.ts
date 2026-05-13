import { client } from "@kaneo/libs";

export type SetTeamMemberRoleRequest = {
  teamId: string;
  workspaceId: string;
  userId: string;
  role: "teamleader" | null;
};

async function setTeamMemberRole({
  teamId,
  workspaceId,
  userId,
  role,
}: SetTeamMemberRoleRequest) {
  const response = await client.team[":teamId"].members[":userId"].role.$put({
    param: { teamId, userId },
    query: { workspaceId },
    json: { role },
  });

  if (!response.ok) {
    throw new Error("Failed to update team member role");
  }

  return response.json();
}

export default setTeamMemberRole;
