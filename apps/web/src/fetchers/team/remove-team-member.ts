import { client } from "@kaneo/libs";

export type RemoveTeamMemberRequest = {
  teamId: string;
  workspaceId: string;
  userId: string;
};

async function removeTeamMember({
  teamId,
  workspaceId,
  userId,
}: RemoveTeamMemberRequest) {
  const response = await client.team[":teamId"].members[":userId"].$delete({
    param: { teamId, userId },
    query: { workspaceId },
  });

  if (!response.ok) {
    throw new Error("Failed to remove team member");
  }

  return response.json();
}

export default removeTeamMember;
