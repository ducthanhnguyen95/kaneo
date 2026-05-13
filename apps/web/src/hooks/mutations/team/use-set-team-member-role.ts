import { useMutation } from "@tanstack/react-query";
import setTeamMemberRole from "@/fetchers/team/set-team-member-role";
import queryClient from "@/query-client";

function useSetTeamMemberRole() {
  return useMutation({
    mutationFn: setTeamMemberRole,
    onSuccess: (_, { teamId, workspaceId }) => {
      queryClient.invalidateQueries({ queryKey: ["team-members", teamId] });
      queryClient.invalidateQueries({ queryKey: ["teams", workspaceId] });
    },
  });
}

export default useSetTeamMemberRole;
