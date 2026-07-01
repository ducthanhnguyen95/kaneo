import { useMutation, useQueryClient } from "@tanstack/react-query";
import completeSprint from "@/fetchers/sprint/complete-sprint";

function useCompleteSprint(projectId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: completeSprint,
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["sprints", projectId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tasks", projectId],
      });
    },
  });
}

export default useCompleteSprint;
