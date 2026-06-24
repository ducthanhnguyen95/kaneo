import type { PluginContext, TaskEstimatedTimeChangedEvent } from "../../types";
import type { JiraConfig } from "../config";
import { enqueueOutboxItem } from "../services/outbox";

/**
 * On an estimate change, enqueue an `update_field` intent carrying the estimate
 * in minutes (Kaneo's unit). The worker maps it to Jira's `timetracking`
 * original estimate via PUT issue. Gated by `syncFields.estimate`.
 */
export async function handleTaskEstimatedTimeChanged(
  event: TaskEstimatedTimeChangedEvent,
  context: PluginContext,
): Promise<void> {
  const config = context.config as JiraConfig;

  if (config.syncFields?.estimate === false) {
    return;
  }

  await enqueueOutboxItem({
    integrationId: context.integrationId,
    taskId: event.taskId,
    actorUserId: event.userId,
    operation: "update_field",
    payload: {
      field: "estimate",
      // Minutes; the worker formats Jira's expected duration string.
      value:
        event.newEstimatedTime == null ? "" : String(event.newEstimatedTime),
    },
    dedupeKey: `update_field:estimate:${event.taskId}`,
  });
}
