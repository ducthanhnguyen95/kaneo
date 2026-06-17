import { useMutation, useQueryClient } from "@tanstack/react-query";
import duplicateTask from "@/fetchers/task/duplicate-task";

export function useDuplicateTask() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (taskId: string) => duplicateTask(taskId),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["tasks", data.projectId] });
      queryClient.invalidateQueries({ queryKey: ["epics", data.projectId] });
    },
  });
}

export default useDuplicateTask;
