import { useQuery } from "@tanstack/react-query";
import { getWorkspaceWorkflow } from "@/fetchers/workflow-status/get-workspace-workflow";

export function useGetWorkspaceWorkflow(workspaceId: string) {
  return useQuery({
    queryKey: ["workspace-workflow", workspaceId],
    queryFn: () => getWorkspaceWorkflow(workspaceId),
    enabled: !!workspaceId,
  });
}
