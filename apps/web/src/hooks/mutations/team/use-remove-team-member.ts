import { useMutation } from "@tanstack/react-query";
import removeTeamMember from "@/fetchers/team/remove-team-member";
import queryClient from "@/query-client";

function useRemoveTeamMember() {
  return useMutation({
    mutationFn: removeTeamMember,
    onSuccess: (_, { teamId, workspaceId }) => {
      queryClient.invalidateQueries({ queryKey: ["team-members", teamId] });
      queryClient.invalidateQueries({ queryKey: ["teams", workspaceId] });
    },
  });
}

export default useRemoveTeamMember;
