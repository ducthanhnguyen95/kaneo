import { workerConfig } from "../config";
import { kaneoApi } from "../lib/api-client";
import { addAttachment } from "../lib/jira-client";
import { noIssueLinkResult, resolveSyncContext } from "../lib/resolve-context";
import { isTransientStatus } from "../lib/retry";
import { httpErrorCode } from "../lib/slack-alert";
import type { OutboxItem } from "../types";
import type { HandlerResult } from "./index";

/**
 * WORKER-ATTACHMENT (BR-04): upload a Kaneo attachment to the linked Jira issue
 * as multipart/form-data, under the actor's identity.
 *
 * - No linked issue yet → skip (done); per-task ordering creates the issue first.
 * - Asset already synced (recorded attachment link) → skip (done): idempotent,
 *   so a retry never uploads the same file twice.
 * - Asset deleted before we ran (API returns 404 for the bytes) → done; there
 *   is nothing left to send.
 *
 * Uploads only. Removing an attachment in Kaneo is handled separately by the
 * `attachment_delete` op (see attachment-delete.ts).
 */
export const attachmentHandler = async (
  item: OutboxItem,
): Promise<HandlerResult> => {
  const resolved = await resolveSyncContext(item);
  if (!resolved.ok) {
    return resolved.result;
  }

  const { config, issueLink, credential, attachment } = resolved.context;

  if (!issueLink) {
    return noIssueLinkResult(config);
  }

  // No asset metadata (deleted) or already uploaded → nothing to do.
  if (!attachment || attachment.alreadySynced) {
    return { status: "done" };
  }

  const issueKey = issueLink.externalId;
  const issueUrl = issueLink.url;

  // Pull the file bytes from the API (the worker never touches object storage).
  let file: Awaited<ReturnType<typeof kaneoApi.getAttachmentFile>>;
  try {
    file = await kaneoApi.getAttachmentFile(item.id);
  } catch (error) {
    return {
      status: "retry",
      error: error instanceof Error ? error.message : String(error),
    };
  }

  // Asset vanished between context resolution and now: nothing to upload.
  if (!file) {
    return { status: "done" };
  }

  let response: Awaited<ReturnType<typeof addAttachment>>;
  try {
    response = await addAttachment(
      credential,
      issueKey,
      { blob: file.blob, filename: attachment.filename || file.filename },
      workerConfig.attachmentTimeoutMs,
    );
  } catch (error) {
    return {
      status: "retry",
      error: error instanceof Error ? error.message : String(error),
    };
  }

  if (response.ok && response.data?.[0]) {
    const created = response.data[0];
    await kaneoApi.recordAttachmentLink(item.id, {
      jiraAttachmentId: created.id,
      url: created.content ?? issueUrl,
      filename: attachment.filename || file.filename,
    });
    return { status: "done" };
  }

  if (isTransientStatus(response.status)) {
    return {
      status: "retry",
      error: `Jira add attachment transient error (HTTP ${response.status})`,
      retryDelayMs: response.retryAfterMs ?? undefined,
    };
  }

  return {
    status: "dead",
    error:
      `Jira add attachment failed (HTTP ${response.status}): ${response.errorText ?? ""}`.trim(),
    issueKey,
    issueUrl,
    code: httpErrorCode(response.status) ?? "unknown",
  };
};
