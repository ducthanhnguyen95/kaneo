import { useQuery } from "@tanstack/react-query";
import getProjectMembers from "@/fetchers/project-member/get-project-members";

export const projectMembersQueryKey = (projectId: string) =>
  ["project-members", projectId] as const;

function useGetProjectMembers(projectId: string) {
  return useQuery({
    queryKey: projectMembersQueryKey(projectId),
    queryFn: () => getProjectMembers(projectId),
    enabled: !!projectId,
  });
}

export default useGetProjectMembers;
