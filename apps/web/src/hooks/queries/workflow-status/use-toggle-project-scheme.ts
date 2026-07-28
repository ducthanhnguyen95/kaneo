import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toggleProjectScheme } from "@/fetchers/workflow-status/toggle-project-scheme";

export function useToggleProjectScheme() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: toggleProjectScheme,
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ["project-workflow", variables.projectId],
      });
      queryClient.invalidateQueries({
        queryKey: ["columns", variables.projectId],
      });
      queryClient.invalidateQueries({
        queryKey: ["projects"],
      });
    },
  });
}
