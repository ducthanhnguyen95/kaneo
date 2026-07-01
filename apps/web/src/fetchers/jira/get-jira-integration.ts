import { getApiUrl } from "@/fetchers/get-api-url";

export type JiraSyncFields = {
  status?: boolean;
  assignee?: boolean;
  title?: boolean;
  description?: boolean;
  priority?: boolean;
  comment?: boolean;
  dueDate?: boolean;
  startDate?: boolean;
  estimate?: boolean;
  attachment?: boolean;
  labels?: boolean;
};

export type JiraIntegrationConfig = {
  siteUrl: string;
  jiraProjectKey: string;
  defaultIssueType: string;
  createIssueOnTaskCreated?: boolean;
  statusMapping?: Record<string, string>;
  priorityMapping?: Record<string, string>;
  startDateFieldId?: string;
  syncFields?: JiraSyncFields;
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
