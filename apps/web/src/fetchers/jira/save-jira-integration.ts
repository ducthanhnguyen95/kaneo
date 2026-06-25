import { getApiUrl } from "@/fetchers/get-api-url";
import type { JiraIntegration, JiraSyncFields } from "./get-jira-integration";

export type SaveJiraIntegrationRequest = {
  siteUrl: string;
  jiraProjectKey: string;
  defaultIssueType?: string;
  createIssueOnTaskCreated?: boolean;
  statusMapping?: Record<string, string>;
  priorityMapping?: Record<string, string>;
  startDateFieldId?: string;
  syncFields?: JiraSyncFields;
};

async function saveJiraIntegration(
  projectId: string,
  json: SaveJiraIntegrationRequest,
): Promise<JiraIntegration> {
  const response = await fetch(
    getApiUrl(`/jira-integration/project/${projectId}`),
    {
      method: "POST",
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

export default saveJiraIntegration;
