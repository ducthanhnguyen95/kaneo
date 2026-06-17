import { useMutation, useQueryClient } from "@tanstack/react-query";
import deleteWorkspaceLabel from "@/fetchers/label/delete-workspace-label";

function useDeleteWorkspaceLabel(workspaceId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => deleteWorkspaceLabel(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["labels", workspaceId],
      });
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
      void queryClient.invalidateQueries({ queryKey: ["task"] });
    },
  });
}

export default useDeleteWorkspaceLabel;
