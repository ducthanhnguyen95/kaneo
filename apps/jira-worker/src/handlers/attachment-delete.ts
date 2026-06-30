import { kaneoApi } from "../lib/api-client";
import { deleteAttachment } from "../lib/jira-client";
import { resolveSyncContext } from "../lib/resolve-context";
import { isTransientStatus } from "../lib/retry";
import { httpErrorCode } from "../lib/slack-alert";
import type { OutboxItem } from "../types";
import type { HandlerResult } from "./index";

/**
 * Delete a Jira attachment when its source asset is removed from the Kaneo task
 * description. The counterpart to the add-only `attachment` op: removing an
 * embedded file in Kaneo now removes the matching Jira attachment.
 *
 * - No linked issue → nothing to delete (done).
 * - No recorded Jira attachment id → the asset was never synced or its link was
 *   already cleared → done (idempotent, safe on retry).
 * - Jira returns 404 → the attachment is already gone; clear our link and finish.
 *
 * On success we drop the recorded attachment link so the mapping does not
 * outlive the file.
 */
export const attachmentDeleteHandler = async (
  item: OutboxItem,
): Promise<HandlerResult> => {
  const resolved = await resolveSyncContext(item);
  if (!resolved.ok) {
    return resolved.result;
  }

  const { issueLink, credential, attachmentDelete } = resolved.context;

  // Without a linked issue there is no Jira attachment to remove. Unlike the
  // add path we never wait for create_issue — a delete of something that was
  // never created is a no-op.
  if (!issueLink) {
    return { status: "done" };
  }

  if (!attachmentDelete?.jiraAttachmentId) {
    return { status: "done" };
  }

  const issueKey = issueLink.externalId;
  const issueUrl = issueLink.url;

  let response: Awaited<ReturnType<typeof deleteAttachment>>;
  try {
    response = await deleteAttachment(
      credential,
      attachmentDelete.jiraAttachmentId,
    );
  } catch (error) {
    return {
      status: "retry",
      error: error instanceof Error ? error.message : String(error),
    };
  }

  // 204 (deleted) or 404 (already gone) → clear the recorded link and finish.
  if (response.ok || response.status === 404) {
    await kaneoApi.deleteAttachmentLink(item.id);
    return { status: "done" };
  }

  if (isTransientStatus(response.status)) {
    return {
      status: "retry",
      error: `Jira delete attachment transient error (HTTP ${response.status})`,
      retryDelayMs: response.retryAfterMs ?? undefined,
    };
  }

  return {
    status: "dead",
    error:
      `Jira delete attachment failed (HTTP ${response.status}): ${response.errorText ?? ""}`.trim(),
    issueKey,
    issueUrl,
    code: httpErrorCode(response.status) ?? "unknown",
  };
};
