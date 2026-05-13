import { useMutation, useQueryClient } from "@tanstack/react-query";
import updateTaskEstimatedTime from "@/fetchers/task/update-task-estimated-time";

function useUpdateTaskEstimatedTime(taskId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (estimatedTime: number | null) =>
      updateTaskEstimatedTime(taskId, estimatedTime),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["task", taskId] });
    },
  });
}

export default useUpdateTaskEstimatedTime;
