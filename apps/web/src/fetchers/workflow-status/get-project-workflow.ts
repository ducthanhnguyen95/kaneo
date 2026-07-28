import { client } from "@kaneo/libs";

export async function getProjectWorkflow(projectId: string) {
  const response = await (client as any)["workflow-status"].project[
    ":projectId"
  ].$get({
    param: { projectId },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  return response.json();
}
