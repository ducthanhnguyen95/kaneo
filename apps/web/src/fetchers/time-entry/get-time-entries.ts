import { client } from "@kaneo/libs";
import type { TimeEntry } from "@/types/time-entry";

async function getTimeEntriesByTaskId(taskId: string): Promise<TimeEntry[]> {
  const response = await client["time-entry"].task[":taskId"].$get({
    param: { taskId },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  return response.json() as Promise<TimeEntry[]>;
}

export default getTimeEntriesByTaskId;
