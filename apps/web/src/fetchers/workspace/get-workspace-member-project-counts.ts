import { client } from "@kaneo/libs";

async function getWorkspaceMemberProjectCounts(workspaceId: string) {
  const response = await client.workspace[":workspaceId"].members.$get({
    param: { workspaceId },
  });

  if (!response.ok) {
    throw new Error(`Workspace member request failed: ${response.status}`);
  }

  return response.json();
}

export default getWorkspaceMemberProjectCounts;
