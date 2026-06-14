import { runJiraLookup } from "@/fetchers/jira/run-jira-lookup";

export type JiraProjectSummary = {
  id: string;
  key: string;
  name: string;
};

async function getJiraProjects(
  siteUrl?: string,
): Promise<JiraProjectSummary[]> {
  return runJiraLookup<JiraProjectSummary[]>({ type: "projects", siteUrl });
}

export default getJiraProjects;
