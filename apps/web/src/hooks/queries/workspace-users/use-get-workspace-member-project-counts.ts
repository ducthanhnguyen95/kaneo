import { useQuery } from "@tanstack/react-query";
import getWorkspaceMemberProjectCounts from "@/fetchers/workspace/get-workspace-member-project-counts";

export const workspaceMemberProjectCountsQueryKey = (workspaceId: string) =>
  ["workspace-member-project-counts", workspaceId] as const;

function useGetWorkspaceMemberProjectCounts(workspaceId: string) {
  return useQuery({
    queryKey: workspaceMemberProjectCountsQueryKey(workspaceId),
    queryFn: () => getWorkspaceMemberProjectCounts(workspaceId),
    enabled: !!workspaceId,
  });
}

export default useGetWorkspaceMemberProjectCounts;
