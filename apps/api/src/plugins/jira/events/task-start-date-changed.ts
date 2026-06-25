import type { PluginContext, TaskStartDateChangedEvent } from "../../types";
import type { JiraConfig } from "../config";
import { enqueueOutboxItem } from "../services/outbox";

function toJiraDate(date: Date | null): string {
  if (!date) {
    return "";
  }
  return new Date(date).toISOString().slice(0, 10);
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
