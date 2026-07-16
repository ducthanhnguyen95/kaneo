import { useMutation, useQueryClient } from "@tanstack/react-query";
import updateTaskReporter from "@/fetchers/task/update-task-reporter";

type UpdateTaskReporterVariables = {
  taskId: string;
  projectId: string;
  reporterId: string;
};

export function useUpdateTaskReporter() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ taskId, reporterId }: UpdateTaskReporterVariables) =>
      updateTaskReporter(taskId, reporterId),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["task", variables.taskId] });
      queryClient.invalidateQueries({
        queryKey: ["tasks", variables.projectId],
      });
      queryClient.invalidateQueries({
        queryKey: ["epics", variables.projectId],
      });
      queryClient.invalidateQueries({ queryKey: ["task-relations"] });
    },
  });
}
