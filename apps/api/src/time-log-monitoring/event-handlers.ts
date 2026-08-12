import { eq } from "drizzle-orm";
import db from "../database";
import { projectTable, taskTable } from "../database/schema";
import { subscribeToEvent } from "../events";
import { formatLocalDate } from "./date-utils";
import { recomputeWorkspaceRange } from "./engine";
import { listPolicies } from "./policy-service";

type TimeEntryEvent = {
  taskId: string;
  userId?: string | null;
  startTime?: Date | string;
  oldStartTime?: Date | string;
  newStartTime?: Date | string;
};

async function handleTimeEntryMutation(data: TimeEntryEvent) {
  if (process.env.ENABLE_TIME_LOG_MONITORING !== "true" || !data.userId) return;
  const [task] = await db
    .select({ workspaceId: projectTable.workspaceId })
    .from(taskTable)
    .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
    .where(eq(taskTable.id, data.taskId))
    .limit(1);
  if (!task) return;
  const policies = await listPolicies(task.workspaceId);
  const timezone = policies[policies.length - 1]?.timezone;
  if (!timezone) return;
  const dates = [data.startTime, data.oldStartTime, data.newStartTime]
    .filter((value): value is Date | string => Boolean(value))
    .map((value) => formatLocalDate(new Date(value), timezone))
    .sort();
  if (!dates.length) return;
  await recomputeWorkspaceRange({
    workspaceId: task.workspaceId,
    fromDate: dates[0] as string,
    toDate: dates[dates.length - 1] as string,
    userIds: [data.userId],
  });
}

for (const eventName of [
  "time-entry.created",
  "time-entry.updated",
  "time-entry.deleted",
]) {
  void subscribeToEvent<TimeEntryEvent>(eventName, handleTimeEntryMutation);
}
