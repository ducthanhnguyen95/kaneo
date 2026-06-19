import { useMutation, useQueryClient } from "@tanstack/react-query";
import deleteWorkspaceLabel from "@/fetchers/label/delete-workspace-label";

function useDeleteWorkspaceLabel(_workspaceId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => deleteWorkspaceLabel(id),
    onSuccess: () => {
      // A workspace label is denormalized across rows (one per task it is
      // assigned to), each cached under ["labels", taskId]. Invalidate the
      // whole ["labels", ...] prefix so every task that shows this label
      // refetches, not just the workspace catalog query.
      void queryClient.invalidateQueries({ queryKey: ["labels"] });
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
      void queryClient.invalidateQueries({ queryKey: ["task"] });
    },
  });
}

export default useDeleteWorkspaceLabel;
