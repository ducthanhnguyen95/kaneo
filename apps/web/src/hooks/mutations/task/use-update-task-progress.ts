import { useMutation, useQueryClient } from "@tanstack/react-query";
import updateTaskProgress from "@/fetchers/task/update-task-progress";

function useUpdateTaskProgress(taskId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (progress: number) => updateTaskProgress(taskId, progress),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["task", taskId] });
    },
  });
}

export default useUpdateTaskProgress;
