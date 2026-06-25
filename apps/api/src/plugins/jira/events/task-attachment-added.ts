import type { PluginContext, TaskAttachmentAddedEvent } from "../../types";
import type { JiraConfig } from "../config";
import { enqueueOutboxItem } from "../services/outbox";

/**
 * On a new attachment, enqueue an `attachment` intent carrying the Kaneo asset
 * id. The worker streams the file bytes from the API and uploads them to the
 * linked Jira issue (multipart). Gated by `syncFields.attachment` (default on).
 *
 * BR-04: this is add-only. Deleting an attachment in Kaneo never removes it
 * from Jira, so there is no corresponding delete intent.
 *
 * The dedupe key is per-asset, so each upload is its own intent and a retry of
 * the same item keeps a stable key (idempotency is enforced worker-side via the
 * recorded attachment link).
 */
export async function handleTaskAttachmentAdded(
  event: TaskAttachmentAddedEvent,
  context: PluginContext,
): Promise<void> {
  const config = context.config as JiraConfig;

  if (config.syncFields?.attachment === false) {
    return;
  }

  await enqueueOutboxItem({
    integrationId: context.integrationId,
    taskId: event.taskId,
    actorUserId: event.userId,
    operation: "attachment",
    payload: {
      assetId: event.assetId,
      filename: event.filename,
    },
    dedupeKey: `attachment:${event.assetId}`,
  });
}
