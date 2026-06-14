import { getApiUrl } from "@/fetchers/get-api-url";

async function deleteJiraIntegration(
  projectId: string,
): Promise<{ success: boolean }> {
  const response = await fetch(
    getApiUrl(`/jira-integration/project/${projectId}`),
    {
      method: "DELETE",
      credentials: "include",
    },
  );

  if (!response.ok) {
    throw new Error(await response.text());
  }

  return (await response.json()) as { success: boolean };
}

export default deleteJiraIntegration;
