import { getApiUrl } from "@/fetchers/get-api-url";
import type { JiraIntegration } from "./get-jira-integration";

async function updateJiraIntegration(
  projectId: string,
  json: { isActive: boolean },
): Promise<JiraIntegration> {
  const response = await fetch(
    getApiUrl(`/jira-integration/project/${projectId}`),
    {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(json),
    },
  );

  if (!response.ok) {
    throw new Error(await response.text());
  }

  return (await response.json()) as JiraIntegration;
}

export default updateJiraIntegration;
