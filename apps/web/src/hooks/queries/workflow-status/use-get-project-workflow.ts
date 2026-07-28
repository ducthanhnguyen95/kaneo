import { useQuery } from "@tanstack/react-query";
import { getProjectWorkflow } from "@/fetchers/workflow-status/get-project-workflow";

export function useGetProjectWorkflow(projectId: string) {
  return useQuery({
    queryKey: ["project-workflow", projectId],
    queryFn: () => getProjectWorkflow(projectId),
    enabled: !!projectId,
  });
}
