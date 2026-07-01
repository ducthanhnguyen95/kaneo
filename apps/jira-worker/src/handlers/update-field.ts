import { stripEmbeddedMedia, textToAdf } from "../lib/adf";
import { updateIssueFields, updateIssueLabel } from "../lib/jira-client";
import { noIssueLinkResult, resolveSyncContext } from "../lib/resolve-context";
import { isTransientStatus } from "../lib/retry";
import { httpErrorCode } from "../lib/slack-alert";
import type { JiraSyncConfig, OutboxItem } from "../types";
import type { HandlerResult } from "./index";

type UpdateFieldPayload = {
  field?: unknown;
  value?: unknown;
  op?: unknown;
};

function getPayload(item: OutboxItem): {
  field: string | null;
  value: string;
  op: "add" | "remove" | null;
} {
  const payload = item.payload as UpdateFieldPayload;
  const field = typeof payload?.field === "string" ? payload.field : null;
  const value = typeof payload?.value === "string" ? payload.value : "";
  const op =
    payload?.op === "add" || payload?.op === "remove" ? payload.op : null;
  return { field, value, op };
}

/** Title-case a Kaneo slug, e.g. `in-progress` -> "In Progress". */
function slugToName(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

type BuiltFields =
  | { kind: "fields"; fields: Record<string, unknown> }
  | { kind: "label"; op: "add" | "remove"; label: string }
  | { kind: "skip" }
  | { kind: "unsupported" };

/**
 * Translate a single Kaneo field change into a Jira `fields` object.
 * - title → summary (plain string)
 * - description → ADF document
 * - priority → mapped Jira priority name (via priorityMapping, else title-case)
 * - dueDate → `duedate` core field (YYYY-MM-DD, or null to clear)
 * - startDate → custom field named by `startDateFieldId` (skip when unset)
 * - estimate → `timetracking.originalEstimate` in minutes (e.g. "90m")
 */
function buildFields(
  field: string,
  value: string,
  config: JiraSyncConfig,
  op: "add" | "remove" | null,
): BuiltFields {
  switch (field) {
    case "title":
      return { kind: "fields", fields: { summary: value } };
    case "labels": {
      const label = value.trim();
      if (!label) {
        return { kind: "skip" };
      }
      return { kind: "label", op: op === "remove" ? "remove" : "add", label };
    }
    case "description":
      // Drop inline media (images / attachment cards) — those files sync to Jira
      // as real attachments, so keeping the raw markup would duplicate them as a
      // stray link in the description.
      return {
        kind: "fields",
        fields: { description: textToAdf(stripEmbeddedMedia(value)) },
      };
    case "priority": {
      const mapped = config.priorityMapping?.[value]?.trim();
      const name = mapped || slugToName(value);
      return { kind: "fields", fields: { priority: { name } } };
    }
    case "dueDate":
      return { kind: "fields", fields: { duedate: value || null } };
    case "startDate": {
      const fieldId = config.startDateFieldId?.trim();
      if (!fieldId) {
        // No custom field configured: nothing we can safely write.
        return { kind: "skip" };
      }
      return { kind: "fields", fields: { [fieldId]: value || null } };
    }
    case "estimate": {
      const minutes = Number.parseInt(value, 10);
      const originalEstimate =
        Number.isFinite(minutes) && minutes > 0 ? `${minutes}m` : "0m";
      return {
        kind: "fields",
        fields: { timetracking: { originalEstimate } },
      };
    }
    default:
      return { kind: "unsupported" };
  }
}

/**
 * WORKER-UPDATE-FIELD: push a single changed field to the linked Jira issue via
 * PUT issue. No linked issue means the task isn't synced yet, so we skip (done).
 * An unknown field is a permanent failure; a field that can't be mapped on this
 * Jira instance (e.g. start date with no custom field) is soft-skipped.
 */
export const updateFieldHandler = async (
  item: OutboxItem,
): Promise<HandlerResult> => {
  const resolved = await resolveSyncContext(item);
  if (!resolved.ok) {
    return resolved.result;
  }

  const { config, issueLink, credential } = resolved.context;

  // No linked issue yet: retry while the issue is still being created (it may be
  // in backoff), otherwise skip when the task isn't synced at all.
  if (!issueLink) {
    return noIssueLinkResult(config);
  }

  const { field, value, op } = getPayload(item);
  if (!field) {
    return {
      status: "dead",
      error: "update_field: missing field in payload",
      issueKey: issueLink.externalId,
      issueUrl: issueLink.url,
      code: "unknown",
    };
  }

  const built = buildFields(field, value, config, op);
  if (built.kind === "skip") {
    return { status: "done" };
  }
  if (built.kind === "unsupported") {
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
    response =
      built.kind === "label"
        ? await updateIssueLabel(credential, issueKey, built.op, built.label)
        : await updateIssueFields(credential, issueKey, built.fields);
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
