import { useMutation, useQueryClient } from "@tanstack/react-query";
import type getColumns from "@/fetchers/column/get-columns";
import reorderColumns from "@/fetchers/column/reorder-columns";

type Columns = Awaited<ReturnType<typeof getColumns>>;

export function useReorderColumns() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      projectId,
      columns,
    }: {
      projectId: string;
      columns: Array<{ id: string; position: number }>;
    }) => reorderColumns(projectId, columns),
    // Optimistically apply the new order so the list doesn't snap back to the
    // old order while the request + refetch are in flight.
    onMutate: async ({ projectId, columns }) => {
      await queryClient.cancelQueries({ queryKey: ["columns", projectId] });
      const previous = queryClient.getQueryData<Columns>([
        "columns",
        projectId,
      ]);
      if (previous) {
        const positionById = new Map(columns.map((c) => [c.id, c.position]));
        queryClient.setQueryData<Columns>(
          ["columns", projectId],
          [...previous]
            .map((col) => ({
              ...col,
              position: positionById.get(col.id) ?? col.position,
            }))
            .sort((a, b) => a.position - b.position),
        );
      }
      return { previous };
    },
    onError: (_error, variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(
          ["columns", variables.projectId],
          context.previous,
        );
      }
    },
    onSettled: async (_data, _error, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["columns", variables.projectId],
          refetchType: "all",
        }),
        queryClient.invalidateQueries({
          queryKey: ["tasks", variables.projectId],
          refetchType: "all",
        }),
      ]);
    },
  });
}
