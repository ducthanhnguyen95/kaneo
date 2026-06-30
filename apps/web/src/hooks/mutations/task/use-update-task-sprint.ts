import { useMutation, useQueryClient } from "@tanstack/react-query";
import updateTaskSprint from "@/fetchers/task/update-task-sprint";

export function useUpdateTaskSprint() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: updateTaskSprint,
    onSuccess: (data) => {
      queryClient.invalidateQueries({
        queryKey: ["task", data.id],
      });
      queryClient.invalidateQueries({
        queryKey: ["tasks", data.projectId],
      });
      queryClient.invalidateQueries({
        queryKey: ["epics", data.projectId],
      });
      queryClient.invalidateQueries({
        queryKey: ["notifications"],
      });
      queryClient.invalidateQueries({
        queryKey: ["projects"],
      });
      queryClient.invalidateQueries({
        queryKey: ["activities", data.id],
      });
    },
  });
}
