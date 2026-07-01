import { useMutation, useQueryClient } from "@tanstack/react-query";
import deleteTask from "@/fetchers/task/delete-task";

export function useDeleteTask() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteTask,
    onSuccess: (data) => {
      if (data?.projectId) {
        queryClient.invalidateQueries({
          queryKey: ["tasks", data.projectId],
        });
        queryClient.invalidateQueries({
          queryKey: ["epics", data.projectId],
        });
      }
    },
  });
}
