import { useMutation, useQueryClient } from "@tanstack/react-query";
import updateTask from "@/fetchers/task/update-task";
import type Task from "@/types/task";

// Persists board drag-and-drop results: sends the changed tasks in parallel
// and invalidates once, instead of a refetch per task like useUpdateTask.
export function useSyncTaskPositions() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (tasks: Task[]) =>
      Promise.all(tasks.map((task) => updateTask(task.id, task))),
    onSettled: (_data, _error, tasks) => {
      const projectId = tasks[0]?.projectId;
      if (!projectId) return;
      queryClient.invalidateQueries({ queryKey: ["tasks", projectId] });
      queryClient.invalidateQueries({ queryKey: ["epics", projectId] });
    },
  });
}
