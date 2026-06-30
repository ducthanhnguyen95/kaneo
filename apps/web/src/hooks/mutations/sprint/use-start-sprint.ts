import { useMutation, useQueryClient } from "@tanstack/react-query";
import startSprint from "@/fetchers/sprint/start-sprint";

function useStartSprint(projectId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: startSprint,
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

export default useStartSprint;
