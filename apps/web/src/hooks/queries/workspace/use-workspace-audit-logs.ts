import { useQuery } from "@tanstack/react-query";
import getWorkspaceAuditLogs, {
  type GetAuditLogsParams,
} from "@/fetchers/workspace/get-workspace-audit-logs";

function useWorkspaceAuditLogs(params: GetAuditLogsParams) {
  return useQuery({
    queryKey: ["workspace-audit-logs", params],
    queryFn: () => getWorkspaceAuditLogs(params),
    enabled: !!params.workspaceId,
    refetchOnMount: "always",
    refetchInterval: 5000, // Poll every 5 seconds for real-time updates
  });
}

export default useWorkspaceAuditLogs;
