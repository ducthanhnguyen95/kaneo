import { useQuery } from "@tanstack/react-query";
import getSprints from "@/fetchers/sprint/get-sprints";

export function useGetSprints(projectId: string, status?: string) {
  return useQuery({
    queryKey: ["sprints", projectId, status],
    queryFn: () => getSprints(projectId, status),
    enabled: !!projectId,
  });
}

export default useGetSprints;
