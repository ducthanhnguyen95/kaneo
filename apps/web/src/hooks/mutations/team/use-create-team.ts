import { useMutation } from "@tanstack/react-query";
import createTeam from "@/fetchers/team/create-team";
import queryClient from "@/query-client";

function useCreateTeam() {
  return useMutation({
    mutationFn: createTeam,
    onSuccess: (_, { workspaceId }) => {
      queryClient.invalidateQueries({ queryKey: ["teams", workspaceId] });
    },
  });
}

export default useCreateTeam;
