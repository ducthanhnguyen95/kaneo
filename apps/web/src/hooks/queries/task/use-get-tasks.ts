import { useQuery } from "@tanstack/react-query";
import getTasks from "@/fetchers/task/get-tasks";

export function useGetTasks(projectId: string, options?: { types?: string }) {
  return useQuery({
    queryKey: ["tasks", projectId, options],
    queryFn: () => getTasks(projectId, options),
    refetchInterval: 30000,
    enabled: !!projectId,
  });
}
