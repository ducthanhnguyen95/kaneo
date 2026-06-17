import { useMutation, useQueryClient } from "@tanstack/react-query";
import updateLabel from "@/fetchers/label/update-label";

function useUpdateLabel() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: updateLabel,
    onSuccess: (updatedLabel) => {
      if (updatedLabel?.workspaceId) {
        void queryClient.invalidateQueries({
          queryKey: ["labels", updatedLabel.workspaceId],
        });
      }
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
      void queryClient.invalidateQueries({ queryKey: ["task"] });
    },
  });
}

export default useUpdateLabel;
