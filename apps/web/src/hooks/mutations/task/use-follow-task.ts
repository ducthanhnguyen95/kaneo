import { useMutation, useQueryClient } from "@tanstack/react-query";
import followTask from "@/fetchers/task/follow-task";

export function useFollowTask() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: followTask,
    onSuccess: (_, taskId) => {
      queryClient.invalidateQueries({
        queryKey: ["task", taskId],
      });
    },
  });
}
