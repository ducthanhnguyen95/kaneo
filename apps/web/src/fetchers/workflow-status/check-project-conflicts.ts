import { client } from "@kaneo/libs";

export async function checkProjectConflicts(projectId: string) {
  const response = await (client as any)["workflow-status"].project[
    ":projectId"
  ]["check-conflicts"].$get({
    param: { projectId },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  return response.json();
}
