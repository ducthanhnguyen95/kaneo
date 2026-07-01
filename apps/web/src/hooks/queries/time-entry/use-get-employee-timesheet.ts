import { useQuery } from "@tanstack/react-query";
import getEmployeeTimesheet from "@/fetchers/time-entry/get-employee-timesheet";

function useGetEmployeeTimesheet({
  workspaceId,
  userId,
}: {
  workspaceId: string;
  userId: string | undefined;
}) {
  return useQuery({
    queryKey: ["employee-timesheet", workspaceId, userId],
    queryFn: () =>
      getEmployeeTimesheet({ workspaceId, userId: userId as string }),
    enabled: !!workspaceId && !!userId,
    refetchOnMount: true,
  });
}

export default useGetEmployeeTimesheet;
