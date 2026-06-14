import { useMutation, useQueryClient } from "@tanstack/react-query";
import saveJiraCredential from "@/fetchers/jira/save-jira-credential";
import { toast } from "@/lib/toast";

export function useSaveJiraCredential() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: saveJiraCredential,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["jira-credential"] });
      toast.success("Jira credential saved. Validating connection...");
    },
    onError: (error) => {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to save Jira credential",
      );
    },
  });
}

export default useSaveJiraCredential;
