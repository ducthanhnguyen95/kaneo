import { client } from "@kaneo/libs";

export async function toggleProjectScheme({
  projectId,
  applyWorkflowScheme,
}: {
  projectId: string;
  applyWorkflowScheme: boolean;
}) {
  const response = await (client as any)["workflow-status"].project[
    ":projectId"
  ]["toggle-scheme"].$patch({
    param: { projectId },
    json: { applyWorkflowScheme },
  });

  if (response.status === 409) {
    const errorData = await response.json();
    const error = new Error("CONFLICTS_FOUND") as Error & {
      conflictsData?: any;
    };
    error.conflictsData = errorData;
    throw error;
  }

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(errorText);
  }

  return response.json();
}
