import { useMutation, useQueryClient } from "@tanstack/react-query";
import deleteJiraCredential from "@/fetchers/jira/delete-jira-credential";
import { toast } from "@/lib/toast";

export function useDeleteJiraCredential() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteJiraCredential,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["jira-credential"] });
      toast.success("Jira disconnected");
    },
    onError: (error) => {
      toast.error(
        error instanceof Error ? error.message : "Failed to disconnect Jira",
      );
    },
  });
}

export default useDeleteJiraCredential;
