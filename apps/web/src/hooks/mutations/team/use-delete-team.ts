import { useMutation } from "@tanstack/react-query";
import deleteTeam from "@/fetchers/team/delete-team";
import queryClient from "@/query-client";

function useDeleteTeam() {
  return useMutation({
    mutationFn: deleteTeam,
    onSuccess: (_, { workspaceId }) => {
      queryClient.invalidateQueries({ queryKey: ["teams", workspaceId] });
    },
  });
}

export default useDeleteTeam;
