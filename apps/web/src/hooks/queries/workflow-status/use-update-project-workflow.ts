import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateProjectWorkflow } from "@/fetchers/workflow-status/update-project-workflow";

export function useUpdateProjectWorkflow() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: updateProjectWorkflow,
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ["project-workflow", variables.projectId],
      });
      queryClient.invalidateQueries({
        queryKey: ["columns", variables.projectId],
      });
    },
  });
}
