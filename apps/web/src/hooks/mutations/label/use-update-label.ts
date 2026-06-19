import { useMutation, useQueryClient } from "@tanstack/react-query";
import updateLabel from "@/fetchers/label/update-label";

function useUpdateLabel() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: updateLabel,
    onSuccess: () => {
      // Renaming/recoloring a label updates every row sharing its name on the
      // backend. Those rows are cached per task under ["labels", taskId], so
      // invalidate the whole ["labels", ...] prefix to refresh all tasks that
      // display this label, not only the workspace catalog query.
      void queryClient.invalidateQueries({ queryKey: ["labels"] });
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
      void queryClient.invalidateQueries({ queryKey: ["task"] });
    },
  });
}

export default useUpdateLabel;
