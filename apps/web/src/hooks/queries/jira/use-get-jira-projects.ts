import { useQuery } from "@tanstack/react-query";
import getJiraProjects from "@/fetchers/jira/get-jira-projects";

function useGetJiraProjects(siteUrl: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["jira-projects", siteUrl ?? ""],
    queryFn: () => getJiraProjects(siteUrl),
    enabled,
    retry: false,
    staleTime: 60_000,
  });
}

export default useGetJiraProjects;
