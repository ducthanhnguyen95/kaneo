import { getApiUrl } from "@/fetchers/get-api-url";

export type JiraProjectSummary = {
  id: string;
  key: string;
  name: string;
};

async function getJiraProjects(
  siteUrl?: string,
): Promise<JiraProjectSummary[]> {
  const query = siteUrl ? `?siteUrl=${encodeURIComponent(siteUrl)}` : "";
  const response = await fetch(getApiUrl(`/jira/projects${query}`), {
    credentials: "include",
  });

  if (!response.ok) {
    throw new Error(await response.text());
  }

  return (await response.json()) as JiraProjectSummary[];
}

export default getJiraProjects;
