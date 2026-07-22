import { useMutation, useQueryClient } from "@tanstack/react-query";
import addProjectMembers from "@/fetchers/project-member/add-project-members";
import { availableProjectMembersQueryKey } from "@/hooks/queries/project-member/use-get-available-project-members";
import { projectMembersQueryKey } from "@/hooks/queries/project-member/use-get-project-members";
import { workspaceMemberProjectCountsQueryKey } from "@/hooks/queries/workspace-users/use-get-workspace-member-project-counts";

function useAddProjectMembers(workspaceId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: addProjectMembers,
    onSuccess: (_data, { projectId }) =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: projectMembersQueryKey(projectId),
        }),
        queryClient.invalidateQueries({
          queryKey: availableProjectMembersQueryKey(projectId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceMemberProjectCountsQueryKey(workspaceId),
        }),
      ]),
  });
}

export default useAddProjectMembers;
