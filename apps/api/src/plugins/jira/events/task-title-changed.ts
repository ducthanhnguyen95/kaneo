import type { PluginContext, TaskTitleChangedEvent } from "../../types";
import type { JiraConfig } from "../config";
import { enqueueOutboxItem } from "../services/outbox";

/**
 * PLUGIN-4: on a title change, enqueue an `update_field` intent carrying the new
 * title. The worker maps it to the Jira `summary` field via PUT issue.
 *
 * Gated by `syncFields.title` (default on). Per-task ordering in the outbox
 * guarantees this runs after the task's create_issue, so the issue exists.
 */
export async function handleTaskTitleChanged(
  event: TaskTitleChangedEvent,
  context: PluginContext,
): Promise<void> {
  const config = context.config as JiraConfig;

  if (config.syncFields?.title === false) {
    return;
  }

  await enqueueOutboxItem({
    integrationId: context.integrationId,
    taskId: event.taskId,
    actorUserId: event.userId,
    operation: "update_field",
    payload: {
      field: "title",
      value: event.newTitle,
    },
    dedupeKey: `update_field:title:${event.taskId}`,
  });
}
