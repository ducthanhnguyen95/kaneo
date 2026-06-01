import { useMutation, useQueryClient } from "@tanstack/react-query";
import updateSprint from "@/fetchers/sprint/update-sprint";

function useUpdateSprint(projectId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: updateSprint,
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["sprints", projectId],
      });
    },
  });
}

export default useUpdateSprint;
