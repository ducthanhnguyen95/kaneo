import type { PluginContext, TaskLabelChangedEvent } from "../../types";
import type { JiraConfig } from "../config";
import { enqueueOutboxItem } from "../services/outbox";
import { toJiraLabel } from "./task-label-assigned";

/**
 * On a label being detached from a task, enqueue an `update_field` intent that
 * removes the (whitespace-stripped) label from the linked Jira issue via the
 * issue `update` verb. Gated by `syncFields.labels` (default on).
 */
export async function handleTaskLabelUnassigned(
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
      op: "remove",
    },
    dedupeKey: `update_field:labels:remove:${event.taskId}:${label}`,
  });
}
