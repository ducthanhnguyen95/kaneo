import { useMutation, useQueryClient } from "@tanstack/react-query";
import createColumn from "@/fetchers/column/create-column";
import type getColumns from "@/fetchers/column/get-columns";

type Columns = Awaited<ReturnType<typeof getColumns>>;

export function useCreateColumn() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      projectId,
      data,
    }: {
      projectId: string;
      data: { name: string; icon?: string; color?: string; isFinal?: boolean };
    }) => createColumn(projectId, data),
    // Optimistically append the new column so the editor updates instantly
    // instead of waiting for the POST + refetch round-trip.
    onMutate: async ({ projectId, data }) => {
      await queryClient.cancelQueries({ queryKey: ["columns", projectId] });
      const previous = queryClient.getQueryData<Columns>([
        "columns",
        projectId,
      ]);
      if (previous) {
        const now = new Date().toISOString();
        queryClient.setQueryData<Columns>(
          ["columns", projectId],
          [
            ...previous,
            {
              id: `optimistic-${now}`,
              projectId,
              name: data.name,
              slug: data.name
                .toLowerCase()
                .trim()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-+|-+$/g, ""),
              position: previous.length,
              icon: data.icon ?? null,
              color: data.color ?? null,
              isFinal: data.isFinal ?? false,
              createdAt: now,
              updatedAt: now,
            },
          ],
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
