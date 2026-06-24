import type { PluginContext, TaskPriorityChangedEvent } from "../../types";
import type { JiraConfig } from "../config";
import { enqueueOutboxItem } from "../services/outbox";

/**
 * On a priority change, enqueue an `update_field` intent carrying the Kaneo
 * priority slug. The worker maps it to a Jira priority name via
 * `priorityMapping` and applies it via PUT issue.
 *
 * Gated by `syncFields.priority` (default on).
 */
export async function handleTaskPriorityChanged(
  event: TaskPriorityChangedEvent,
  context: PluginContext,
): Promise<void> {
  const config = context.config as JiraConfig;

  if (config.syncFields?.priority === false) {
    return;
  }

  await enqueueOutboxItem({
    integrationId: context.integrationId,
    taskId: event.taskId,
    actorUserId: event.userId,
    operation: "update_field",
    payload: {
      field: "priority",
      value: event.newPriority,
    },
    dedupeKey: `update_field:priority:${event.taskId}`,
  });
}
