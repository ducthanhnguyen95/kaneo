import { useQuery } from "@tanstack/react-query";
import getJiraCredentialStatus from "@/fetchers/jira/get-jira-credential-status";

function useGetJiraCredentialStatus() {
  return useQuery({
    queryKey: ["jira-credential"],
    queryFn: getJiraCredentialStatus,
    // While the worker is validating a freshly-saved token (connected but not
    // yet valid and no error recorded), poll so the UI reflects the result.
    refetchInterval: (query) => {
      const data = query.state.data;
      if (data?.connected && !data.isValid && !data.lastError) {
        return 3000;
      }
      return false;
    },
  });
}

export default useGetJiraCredentialStatus;
