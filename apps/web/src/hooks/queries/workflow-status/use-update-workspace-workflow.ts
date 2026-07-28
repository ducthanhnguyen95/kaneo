import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateWorkspaceWorkflow } from "@/fetchers/workflow-status/update-workspace-workflow";

export function useUpdateWorkspaceWorkflow() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: updateWorkspaceWorkflow,
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ["workspace-workflow", variables.workspaceId],
      });
    },
  });
}
