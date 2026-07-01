import type { PluginContext, TaskDescriptionChangedEvent } from "../../types";
import type { JiraConfig } from "../config";
import {
  enqueueOutboxItem,
  filterSyncedAttachmentAssetIds,
} from "../services/outbox";

/**
 * Collect the Kaneo asset ids referenced by a description body. Attachments are
 * embedded inline in the rich text — images as `![alt](/api/asset/:id)` and
 * other files as `<kaneo-attachment url="/api/asset/:id" .../>` — so every
 * reference points at `/api/asset/<assetId>`. We match that path anywhere in the
 * text to recover the set of assets the description currently shows.
 */
function extractAssetIds(text: string | null): Set<string> {
  const ids = new Set<string>();
  if (!text) {
    return ids;
  }

  const pattern = /\/asset\/([a-zA-Z0-9_-]+)/g;
  let match: RegExpExecArray | null = pattern.exec(text);
  while (match !== null) {
    if (match[1]) {
      ids.add(match[1]);
    }
    match = pattern.exec(text);
  }

  return ids;
}

/**
 * PLUGIN-5: on a description change, enqueue an `update_field` intent carrying
 * the new description. The worker maps it to the Jira `description` field (ADF)
 * via PUT issue.
 *
 * Removing an embedded attachment is also a description change: the asset's
 * `/api/asset/:id` reference disappears from the body. For each removed asset
 * that was actually synced to Jira, enqueue an `attachment_delete` intent so the
 * worker removes the matching Jira attachment (the counterpart to the add-only
 * `attachment` op). Gated by `syncFields.attachment`.
 *
 * Per-task ordering in the outbox guarantees both run after the task's
 * create_issue, so the issue exists.
 */
export async function handleTaskDescriptionChanged(
  event: TaskDescriptionChangedEvent,
  context: PluginContext,
): Promise<void> {
  const config = context.config as JiraConfig;

  // Attachment removals are detected from the description diff regardless of the
  // description-sync setting, but are gated by the attachment-sync setting.
  if (config.syncFields?.attachment !== false) {
    const oldIds = extractAssetIds(event.oldDescription);
    const newIds = extractAssetIds(event.newDescription);
    const removedIds = [...oldIds].filter((id) => !newIds.has(id));

    if (removedIds.length > 0) {
      const syncedRemoved = await filterSyncedAttachmentAssetIds(
        event.taskId,
        context.integrationId,
        removedIds,
      );

      for (const assetId of syncedRemoved) {
        await enqueueOutboxItem({
          integrationId: context.integrationId,
          taskId: event.taskId,
          actorUserId: event.userId,
          operation: "attachment_delete",
          payload: { assetId },
          dedupeKey: `attachment_delete:${assetId}`,
        });
      }
    }
  }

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
