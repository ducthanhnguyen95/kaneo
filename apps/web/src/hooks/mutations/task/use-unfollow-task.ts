import { useMutation, useQueryClient } from "@tanstack/react-query";
import unfollowTask from "@/fetchers/task/unfollow-task";

export function useUnfollowTask() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: unfollowTask,
    onSuccess: (_, taskId) => {
      queryClient.invalidateQueries({
        queryKey: ["task", taskId],
      });
    },
  });
}
