import type { PluginContext, TaskDescriptionChangedEvent } from "../../types";
import type { JiraConfig } from "../config";
import { enqueueOutboxItem } from "../services/outbox";

/**
 * PLUGIN-5: on a description change, enqueue an `update_field` intent carrying
 * the new description. The worker maps it to the Jira `description` field (ADF)
 * via PUT issue.
 *
 * Gated by `syncFields.description` (default on). Per-task ordering in the
 * outbox guarantees this runs after the task's create_issue, so the issue
 * exists.
 */
export async function handleTaskDescriptionChanged(
  event: TaskDescriptionChangedEvent,
  context: PluginContext,
): Promise<void> {
  const config = context.config as JiraConfig;

  if (config.syncFields?.description === false) {
    return;
  }

  await enqueueOutboxItem({
    integrationId: context.integrationId,
    taskId: event.taskId,
    actorUserId: event.userId,
    operation: "update_field",
    payload: {
      field: "description",
      value: event.newDescription ?? "",
    },
    dedupeKey: `update_field:description:${event.taskId}`,
  });
}
