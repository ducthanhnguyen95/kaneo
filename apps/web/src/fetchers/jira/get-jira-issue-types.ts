import { runJiraLookup } from "@/fetchers/jira/run-jira-lookup";

export type JiraIssueTypeSummary = {
  id: string;
  name: string;
  subtask: boolean;
};

async function getJiraIssueTypes(
  projectKey: string,
  siteUrl?: string,
): Promise<JiraIssueTypeSummary[]> {
  return runJiraLookup<JiraIssueTypeSummary[]>({
    type: "issue_types",
    projectKey,
    siteUrl,
  });
}

export default getJiraIssueTypes;
