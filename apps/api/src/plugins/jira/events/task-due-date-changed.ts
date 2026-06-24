import type { PluginContext, TaskDueDateChangedEvent } from "../../types";
import type { JiraConfig } from "../config";
import { enqueueOutboxItem } from "../services/outbox";

/**
 * Format a date as `YYYY-MM-DD` (UTC), the shape Jira's `duedate` core field
 * expects. Returns an empty string to clear the field when the date is null.
 */
function toJiraDate(date: Date | null): string {
  if (!date) {
    return "";
  }
  return new Date(date).toISOString().slice(0, 10);
}

/**
 * On a due date change, enqueue an `update_field` intent. The worker writes the
 * Jira `duedate` core field via PUT issue. Gated by `syncFields.dueDate`.
 */
export async function handleTaskDueDateChanged(
  event: TaskDueDateChangedEvent,
  context: PluginContext,
): Promise<void> {
  const config = context.config as JiraConfig;

  if (config.syncFields?.dueDate === false) {
    return;
  }

  await enqueueOutboxItem({
    integrationId: context.integrationId,
    taskId: event.taskId,
    actorUserId: event.userId,
    operation: "update_field",
    payload: {
      field: "dueDate",
      value: toJiraDate(event.newDueDate),
    },
    dedupeKey: `update_field:dueDate:${event.taskId}`,
  });
}
