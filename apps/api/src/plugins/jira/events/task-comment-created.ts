import type { PluginContext, TaskCommentCreatedEvent } from "../../types";
import type { JiraConfig } from "../config";
import { enqueueOutboxItem } from "../services/outbox";

/**
 * On a new comment, enqueue a `comment` intent carrying the raw comment body.
 * The worker posts it to the linked Jira issue (as ADF) under the actor's
 * identity. Gated by `syncFields.comment` (default on).
 *
 * The dedupe key is per-comment (via the Kaneo activity id) so distinct
 * comments never coalesce, while a retried item keeps a stable key.
 */
export async function handleTaskCommentCreated(
  event: TaskCommentCreatedEvent,
  context: PluginContext,
): Promise<void> {
  const config = context.config as JiraConfig;

  if (config.syncFields?.comment === false) {
    return;
  }

  if (!event.content.trim()) {
    return;
  }

  await enqueueOutboxItem({
    integrationId: context.integrationId,
    taskId: event.taskId,
    actorUserId: event.userId,
    operation: "comment",
    payload: {
      body: event.content,
      commentId: event.commentId ?? null,
    },
    dedupeKey: `comment:${event.commentId ?? event.taskId}`,
  });
}
