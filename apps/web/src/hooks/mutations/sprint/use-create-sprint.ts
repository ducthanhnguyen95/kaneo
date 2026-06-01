import { useMutation, useQueryClient } from "@tanstack/react-query";
import createSprint from "@/fetchers/sprint/create-sprint";

function useCreateSprint() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createSprint,
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({
        queryKey: ["sprints", variables.projectId],
      });
    },
  });
}

export default useCreateSprint;
