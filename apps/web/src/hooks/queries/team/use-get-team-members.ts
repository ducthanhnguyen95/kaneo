import { useQuery } from "@tanstack/react-query";
import getTeamMembers from "@/fetchers/team/get-team-members";

function useGetTeamMembers({
  teamId,
  workspaceId,
}: {
  teamId?: string;
  workspaceId?: string;
}) {
  return useQuery({
    queryKey: ["team-members", teamId],
    enabled: !!teamId && !!workspaceId,
    queryFn: () =>
      getTeamMembers({
        teamId: teamId as string,
        workspaceId: workspaceId as string,
      }),
  });
}

export default useGetTeamMembers;
