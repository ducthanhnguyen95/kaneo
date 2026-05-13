import { client } from "@kaneo/libs";

export type TimePeriod =
  | "today"
  | "this_week"
  | "this_month"
  | "this_year"
  | "custom";

async function getMyTimeLogs({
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
  const query: Record<string, string> = { period };
  if (from) query.from = from;
  if (to) query.to = to;

  const response = await client["time-entry"]["my-logs"][":workspaceId"].$get({
    param: { workspaceId },
    query,
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  return response.json();
}

export default getMyTimeLogs;
