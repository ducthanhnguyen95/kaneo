import { client } from "@kaneo/libs";

export type AddTeamMemberRequest = {
  teamId: string;
  workspaceId: string;
  userId: string;
};

async function addTeamMember({
  teamId,
  workspaceId,
  userId,
}: AddTeamMemberRequest) {
  const response = await client.team[":teamId"].members.$post({
    param: { teamId },
    query: { workspaceId },
    json: { userId },
  });

  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(
      (error as { message?: string } | null)?.message ??
        "Failed to add team member",
    );
  }

  return response.json();
}

export default addTeamMember;
