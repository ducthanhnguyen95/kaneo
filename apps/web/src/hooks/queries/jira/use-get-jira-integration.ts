import { useQuery } from "@tanstack/react-query";
import getJiraIntegration from "@/fetchers/jira/get-jira-integration";

function useGetJiraIntegration(projectId: string) {
  return useQuery({
    queryKey: ["jira-integration", projectId],
    queryFn: () => getJiraIntegration(projectId),
    enabled: Boolean(projectId),
  });
}

export default useGetJiraIntegration;
