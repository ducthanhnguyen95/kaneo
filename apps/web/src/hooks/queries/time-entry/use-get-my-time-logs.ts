import { useQuery } from "@tanstack/react-query";
import getMyTimeLogs, {
  type TimePeriod,
} from "@/fetchers/time-entry/get-my-time-logs";

function useGetMyTimeLogs({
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
    queryKey: ["my-time-logs", workspaceId, period, from, to],
    queryFn: () => getMyTimeLogs({ workspaceId, period, from, to }),
    enabled: !!workspaceId && (period !== "custom" || (!!from && !!to)),
    refetchOnMount: true,
  });
}

export default useGetMyTimeLogs;
