import { useQuery } from "@tanstack/react-query";
import type { TimePeriod } from "@/fetchers/time-entry/get-my-time-logs";
import getWorkspaceTimesheet from "@/fetchers/time-entry/get-workspace-timesheet";

function useGetWorkspaceTimesheet({
  workspaceId,
  period = "this_week",
  from,
  to,
}: {
  workspaceId: string;
  period?: TimePeriod;
  from?: string;
  to?: string;
}) {
  return useQuery({
    queryKey: ["workspace-timesheet", workspaceId, period, from, to],
    queryFn: () => getWorkspaceTimesheet({ workspaceId, period, from, to }),
    enabled: !!workspaceId && (period !== "custom" || (!!from && !!to)),
    refetchOnMount: true,
  });
}

export default useGetWorkspaceTimesheet;
