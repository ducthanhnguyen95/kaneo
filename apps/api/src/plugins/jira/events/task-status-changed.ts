import type { PluginContext, TaskStatusChangedEvent } from "../../types";
import type { JiraConfig } from "../config";
import { enqueueOutboxItem } from "../services/outbox";

/**
 * PLUGIN-3: on a status change, enqueue a `transition` intent carrying the new
 * Kaneo column slug. The worker maps it to a Jira status name via
 * `statusMapping` and performs the matching transition.
 *
 * Gated by `syncFields.status` (default on). Per-task ordering in the outbox
 * guarantees this runs after the task's create_issue, so the issue exists.
 */
export async function handleTaskStatusChanged(
  event: TaskStatusChangedEvent,
  context: PluginContext,
): Promise<void> {
  const config = context.config as JiraConfig;

  if (config.syncFields?.status === false) {
    return;
  }

  await enqueueOutboxItem({
    integrationId: context.integrationId,
    taskId: event.taskId,
    actorUserId: event.userId,
    operation: "transition",
    payload: {
      targetStatus: event.newStatus,
      previousStatus: event.oldStatus,
    },
    dedupeKey: `transition:${event.taskId}`,
  });
}
