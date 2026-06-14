import { useMutation, useQueryClient } from "@tanstack/react-query";
import deleteJiraIntegration from "@/fetchers/jira/delete-jira-integration";
import saveJiraIntegration, {
  type SaveJiraIntegrationRequest,
} from "@/fetchers/jira/save-jira-integration";
import updateJiraIntegration from "@/fetchers/jira/update-jira-integration";

export function useSaveJiraIntegration() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      projectId,
      data,
    }: {
      projectId: string;
      data: SaveJiraIntegrationRequest;
    }) => saveJiraIntegration(projectId, data),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({
        queryKey: ["jira-integration", variables.projectId],
      });
    },
  });
}

export function useUpdateJiraIntegration() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      projectId,
      json,
    }: {
      projectId: string;
      json: { isActive: boolean };
    }) => updateJiraIntegration(projectId, json),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({
        queryKey: ["jira-integration", variables.projectId],
      });
    },
  });
}

export function useDeleteJiraIntegration() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (projectId: string) => deleteJiraIntegration(projectId),
    onSuccess: (_data, projectId) => {
      void queryClient.invalidateQueries({
        queryKey: ["jira-integration", projectId],
      });
    },
  });
}
