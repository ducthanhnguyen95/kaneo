import { updateIssueFields } from "../lib/jira-client";
import { resolveSyncContext } from "../lib/resolve-context";
import { isTransientStatus } from "../lib/retry";
import { httpErrorCode } from "../lib/slack-alert";
import type { OutboxItem } from "../types";
import type { HandlerResult } from "./index";

type UpdateFieldPayload = {
  field?: unknown;
  value?: unknown;
};

function getPayload(item: OutboxItem): {
  field: string | null;
  value: string;
} {
  const payload = item.payload as UpdateFieldPayload;
  const field = typeof payload?.field === "string" ? payload.field : null;
  const value = typeof payload?.value === "string" ? payload.value : "";
  return { field, value };
}

/**
 * Wrap plain text into a minimal Atlassian Document Format (ADF) doc. Jira
 * Cloud REST v3 requires `description` to be ADF, not a raw string. Each line
 * becomes its own paragraph; an empty string yields an empty doc that clears
 * the field.
 */
function textToAdf(text: string): Record<string, unknown> {
  if (!text) {
    return { type: "doc", version: 1, content: [] };
  }

  const content = text.split("\n").map((line) =>
    line.length > 0
      ? {
          type: "paragraph",
          content: [{ type: "text", text: line }],
        }
      : { type: "paragraph", content: [] },
  );

  return { type: "doc", version: 1, content };
}

function buildFields(
  field: string,
  value: string,
): Record<string, unknown> | null {
  switch (field) {
    case "title":
      return { summary: value };
    case "description":
      return { description: textToAdf(value) };
    default:
      return null;
  }
}

/**
 * WORKER-UPDATE-FIELD: push a single changed field (title → summary,
 * description → ADF) to the linked Jira issue via PUT issue. No linked issue
 * means the task isn't synced yet, so we skip (done). An unknown field is a
 * permanent failure.
 */
export const updateFieldHandler = async (
  item: OutboxItem,
): Promise<HandlerResult> => {
  const resolved = await resolveSyncContext(item);
  if (!resolved.ok) {
    return resolved.result;
  }

  const { issueLink, credential } = resolved.context;

  // No linked issue yet: nothing to update. Per-task ordering runs create_issue
  // first; if the task simply isn't synced, skip.
  if (!issueLink) {
    return { status: "done" };
  }

  const { field, value } = getPayload(item);
  if (!field) {
    return {
      status: "dead",
      error: "update_field: missing field in payload",
      issueKey: issueLink.externalId,
      issueUrl: issueLink.url,
      code: "unknown",
    };
  }

  const fields = buildFields(field, value);
  if (!fields) {
    return {
      status: "dead",
      error: `update_field: unsupported field "${field}"`,
      issueKey: issueLink.externalId,
      issueUrl: issueLink.url,
      code: "unknown",
    };
  }

  const issueKey = issueLink.externalId;
  const issueUrl = issueLink.url;

  let response: Awaited<ReturnType<typeof updateIssueFields>>;
  try {
    response = await updateIssueFields(credential, issueKey, fields);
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
      error: `Jira update field transient error (HTTP ${response.status})`,
      retryDelayMs: response.retryAfterMs ?? undefined,
    };
  }

  return {
    status: "dead",
    error:
      `Jira update field failed (HTTP ${response.status}): ${response.errorText ?? ""}`.trim(),
    issueKey,
    issueUrl,
    code: httpErrorCode(response.status) ?? "unknown",
  };
};
