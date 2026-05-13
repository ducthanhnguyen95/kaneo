import { useMutation } from "@tanstack/react-query";
import addTeamMember from "@/fetchers/team/add-team-member";
import queryClient from "@/query-client";

function useAddTeamMember() {
  return useMutation({
    mutationFn: addTeamMember,
    onSuccess: (_, { teamId, workspaceId }) => {
      queryClient.invalidateQueries({ queryKey: ["team-members", teamId] });
      queryClient.invalidateQueries({ queryKey: ["teams", workspaceId] });
    },
  });
}

export default useAddTeamMember;
