import { useMutation, useQueryClient } from "@tanstack/react-query";
import { resolveProjectConflicts } from "@/fetchers/workflow-status/resolve-project-conflicts";

export function useResolveProjectConflicts() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: resolveProjectConflicts,
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ["project-workflow", variables.projectId],
      });
      queryClient.invalidateQueries({
        queryKey: ["columns", variables.projectId],
      });
      queryClient.invalidateQueries({
        queryKey: ["tasks"],
      });
      queryClient.invalidateQueries({
        queryKey: ["projects"],
      });
    },
  });
}
