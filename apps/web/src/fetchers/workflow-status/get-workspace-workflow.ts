import { client } from "@kaneo/libs";

export async function getWorkspaceWorkflow(workspaceId: string) {
  const response = await (client as any)["workflow-status"].workspace[
    ":workspaceId"
  ].$get({
    param: { workspaceId },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  return response.json();
}
