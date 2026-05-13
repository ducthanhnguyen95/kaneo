import { useQuery } from "@tanstack/react-query";
import getMyTasks from "@/fetchers/task/get-my-tasks";

function useGetMyTasks({
  workspaceId,
  includeCompleted = false,
}: {
  workspaceId: string;
  includeCompleted?: boolean;
}) {
  return useQuery({
    queryKey: ["my-tasks", workspaceId, includeCompleted],
    queryFn: () => getMyTasks({ workspaceId, includeCompleted }),
    enabled: !!workspaceId,
  });
}

export default useGetMyTasks;
