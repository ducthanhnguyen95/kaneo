import { useQuery } from "@tanstack/react-query";
import getJiraIssueTypes from "@/fetchers/jira/get-jira-issue-types";

function useGetJiraIssueTypes(
  projectKey: string,
  siteUrl: string | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ["jira-issue-types", siteUrl ?? "", projectKey],
    queryFn: () => getJiraIssueTypes(projectKey, siteUrl),
    enabled: enabled && Boolean(projectKey),
    retry: false,
    staleTime: 60_000,
  });
}

export default useGetJiraIssueTypes;
