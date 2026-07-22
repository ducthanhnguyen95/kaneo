import { useMutation, useQueryClient } from "@tanstack/react-query";
import updateProjectMemberRole from "@/fetchers/project-member/update-project-member-role";
import { projectMembersQueryKey } from "@/hooks/queries/project-member/use-get-project-members";

function useUpdateProjectMemberRole() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: updateProjectMemberRole,
    onSuccess: (_data, { projectId }) =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: projectMembersQueryKey(projectId),
        }),
        queryClient.invalidateQueries({ queryKey: ["projects"] }),
      ]),
  });
}

export default useUpdateProjectMemberRole;
