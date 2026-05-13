import { useQuery } from "@tanstack/react-query";
import getTaskChildren from "@/fetchers/task/get-task-children";

export function useGetTaskChildren(
  projectId: string,
  parentId: string,
  types?: string,
) {
  return useQuery({
    queryKey: ["task-children", projectId, parentId, types],
    queryFn: () => getTaskChildren(projectId, parentId, types),
    enabled: Boolean(projectId) && Boolean(parentId),
  });
}
