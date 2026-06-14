import { getApiUrl } from "@/fetchers/get-api-url";

export type JiraIssueTypeSummary = {
  id: string;
  name: string;
  subtask: boolean;
};

async function getJiraIssueTypes(
  projectKey: string,
  siteUrl?: string,
): Promise<JiraIssueTypeSummary[]> {
  const query = siteUrl ? `?siteUrl=${encodeURIComponent(siteUrl)}` : "";
  const response = await fetch(
    getApiUrl(
      `/jira/projects/${encodeURIComponent(projectKey)}/issue-types${query}`,
    ),
    { credentials: "include" },
  );

  if (!response.ok) {
    throw new Error(await response.text());
  }

  return (await response.json()) as JiraIssueTypeSummary[];
}

export default getJiraIssueTypes;
