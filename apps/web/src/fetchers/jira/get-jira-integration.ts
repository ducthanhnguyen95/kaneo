import { getApiUrl } from "@/fetchers/get-api-url";

export type JiraIntegrationConfig = {
  siteUrl: string;
  jiraProjectKey: string;
  defaultIssueType: string;
  createIssueOnTaskCreated?: boolean;
  statusMapping?: Record<string, string>;
  syncFields?: { status?: boolean };
};

export type JiraIntegration = {
  id: string;
  projectId: string;
  isActive: boolean;
  config: JiraIntegrationConfig | null;
  createdAt: string;
  updatedAt: string;
};

async function getJiraIntegration(
  projectId: string,
): Promise<JiraIntegration | null> {
  const response = await fetch(
    getApiUrl(`/jira-integration/project/${projectId}`),
    { credentials: "include" },
  );

  if (!response.ok) {
    throw new Error(await response.text());
  }

  return (await response.json()) as JiraIntegration | null;
}

export default getJiraIntegration;
