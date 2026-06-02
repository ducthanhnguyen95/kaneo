import { useMutation, useQueryClient } from "@tanstack/react-query";
import updateProject from "@/fetchers/project/update-project";

function useUpdateProject() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: updateProject,
    onSuccess: (_data, variables) => {
      const projectId = variables.id;
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["projects"] }),
        queryClient.invalidateQueries({ queryKey: ["tasks", projectId] }),
        queryClient.invalidateQueries({ queryKey: ["epics", projectId] }),
      ]);
    },
  });
}

export default useUpdateProject;
