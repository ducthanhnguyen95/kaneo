import type { PluginContext, TaskStartDateChangedEvent } from "../../types";
import type { JiraConfig } from "../config";
import { enqueueOutboxItem } from "../services/outbox";

/**
 * Format a date as `YYYY-MM-DD` in the Kaneo display timezone so the calendar
 * day matches the UI. A bare `toISOString()` truncates in UTC and shifts the
 * date back a day for positive-offset zones. Empty string clears the field.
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
 * On a start date change, enqueue an `update_field` intent. Jira has no
 * universal start date core field, so the worker writes the custom field named
 * by `startDateFieldId`; when that is unset the worker soft-skips. Gated by
 * `syncFields.startDate`.
 */
export async function handleTaskStartDateChanged(
  event: TaskStartDateChangedEvent,
  context: PluginContext,
): Promise<void> {
  const config = context.config as JiraConfig;

  if (config.syncFields?.startDate === false) {
    return;
  }

  await enqueueOutboxItem({
    integrationId: context.integrationId,
    taskId: event.taskId,
    actorUserId: event.userId,
    operation: "update_field",
    payload: {
      field: "startDate",
      value: toJiraDate(event.newStartDate),
    },
    dedupeKey: `update_field:startDate:${event.taskId}`,
  });
}
