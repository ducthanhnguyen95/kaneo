import { useQuery } from "@tanstack/react-query";
import getAvailableProjectMembers from "@/fetchers/project-member/get-available-project-members";

export const availableProjectMembersQueryKey = (projectId: string) =>
  ["project-members", projectId, "available"] as const;

function useGetAvailableProjectMembers({
  projectId,
  enabled,
}: {
  projectId: string;
  enabled: boolean;
}) {
  return useQuery({
    queryKey: availableProjectMembersQueryKey(projectId),
    queryFn: () => getAvailableProjectMembers(projectId),
    enabled: enabled && !!projectId,
  });
}

export default useGetAvailableProjectMembers;
