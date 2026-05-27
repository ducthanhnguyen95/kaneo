import { useQuery } from "@tanstack/react-query";
import getTeams from "@/fetchers/team/get-teams";

function useGetTeams({ workspaceId }: { workspaceId?: string }) {
  return useQuery({
    queryKey: ["teams", workspaceId],
    enabled: !!workspaceId,
    queryFn: () => getTeams({ workspaceId: workspaceId as string }),
  });
}

export default useGetTeams;
