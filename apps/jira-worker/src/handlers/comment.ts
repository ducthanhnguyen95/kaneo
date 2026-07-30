import { stripEmbeddedMedia, textToAdf } from "../lib/adf";
import { addComment } from "../lib/jira-client";
import { noIssueLinkResult, resolveSyncContext } from "../lib/resolve-context";
import { isTransientStatus } from "../lib/retry";
import { httpErrorCode } from "../lib/slack-alert";
import type { OutboxItem } from "../types";
import type { HandlerResult } from "./index";

function getBody(item: OutboxItem): string | null {
  const payload = item.payload as { body?: unknown };
  return typeof payload?.body === "string" ? payload.body : null;
}

/**
 * WORKER-COMMENT: post a Kaneo comment to the linked Jira issue as an ADF
 * comment, under the actor's identity. If issue creation is still pending,
 * retry until the link exists. An empty body is treated as nothing to do.
 *
 * Note: Jira's comment API is not idempotent, so a successful POST whose result
 * is lost before completion could re-post on retry. The per-comment dedupe key
 * avoids duplicate enqueues; cross-retry de-duplication is out of scope here.
 */
export const commentHandler = async (
  item: OutboxItem,
): Promise<HandlerResult> => {
  const resolved = await resolveSyncContext(item);
  if (!resolved.ok) {
    return resolved.result;
  }

  const { config, issueLink, credential } = resolved.context;

  if (!issueLink) {
    return noIssueLinkResult(config);
  }

  const body = getBody(item);
  if (!body || !body.trim()) {
    return { status: "done" };
  }

  // Strip Kaneo-only markup (attachment cards, embeds, mentions, inline images)
  // so the Jira comment shows clean text instead of raw tags. Uploaded files
  // sync separately to the issue's attachments — Jira has no API to embed a file
  // inside a comment. An attachment-only comment collapses to empty here, so we
  // skip posting an empty comment.
  const cleanBody = stripEmbeddedMedia(body);
  if (!cleanBody.trim()) {
    return { status: "done" };
  }

  const issueKey = issueLink.externalId;
  const issueUrl = issueLink.url;

  let response: Awaited<ReturnType<typeof addComment>>;
  try {
    response = await addComment(credential, issueKey, textToAdf(cleanBody));
  } catch (error) {
    return {
      status: "retry",
      error: error instanceof Error ? error.message : String(error),
    };
  }

  if (response.ok) {
    return { status: "done" };
  }

  if (isTransientStatus(response.status)) {
    return {
      status: "retry",
      error: `Jira add comment transient error (HTTP ${response.status})`,
      retryDelayMs: response.retryAfterMs ?? undefined,
    };
  }

  return {
    status: "dead",
    error:
      `Jira add comment failed (HTTP ${response.status}): ${response.errorText ?? ""}`.trim(),
    issueKey,
    issueUrl,
    code: httpErrorCode(response.status) ?? "unknown",
  };
};
