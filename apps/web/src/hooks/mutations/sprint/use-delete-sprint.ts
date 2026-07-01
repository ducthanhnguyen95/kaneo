import { useMutation, useQueryClient } from "@tanstack/react-query";
import deleteSprint from "@/fetchers/sprint/delete-sprint";

function useDeleteSprint(projectId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteSprint,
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

export default useDeleteSprint;
