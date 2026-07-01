import type { PluginContext, TaskDueDateChangedEvent } from "../../types";
import type { JiraConfig } from "../config";
import { enqueueOutboxItem } from "../services/outbox";

/**
 * Format a date as `YYYY-MM-DD` for Jira's `duedate` core field, resolved in the
 * Kaneo display timezone so the calendar day matches what the user sees in the
 * UI. A bare `toISOString()` would truncate in UTC and shift the date back a day
 * for positive-offset zones (e.g. a due date of Jul 1 saved as Jun 30T17:00Z
 * would sync as Jun 30). Returns an empty string to clear the field when null.
 */
function toJiraDate(date: Date | null): string {
  if (!date) {
    return "";
  }
  // en-CA yields a `YYYY-MM-DD` format; the timezone matches the Kaneo UI.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(date));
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
