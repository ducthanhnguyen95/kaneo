import type { PluginContext, TaskLabelChangedEvent } from "../../types";
import type { JiraConfig } from "../config";
import { enqueueOutboxItem } from "../services/outbox";

/**
 * Jira labels cannot contain whitespace, so collapse any runs of whitespace in
 * the Kaneo label name to a single hyphen before syncing.
 */
export function toJiraLabel(name: string): string {
  return name.trim().replace(/\s+/g, "-");
}

/**
 * On a label being attached to a task, enqueue an `update_field` intent that
 * adds the (whitespace-stripped) label to the linked Jira issue. The worker uses
 * the issue `update` verb so it only adds this one label without clobbering
 * others. Gated by `syncFields.labels` (default on).
 */
export async function handleTaskLabelAssigned(
  event: TaskLabelChangedEvent,
  context: PluginContext,
): Promise<void> {
  const config = context.config as JiraConfig;

  if (config.syncFields?.labels === false) {
    return;
  }

  const label = toJiraLabel(event.labelName);
  if (!label) {
    return;
  }

  await enqueueOutboxItem({
    integrationId: context.integrationId,
    taskId: event.taskId,
    actorUserId: event.userId,
    operation: "update_field",
    payload: {
      field: "labels",
      value: label,
      op: "add",
    },
    dedupeKey: `update_field:labels:add:${event.taskId}:${label}`,
  });
}
