import type { HandlerResult } from "../handlers";
import type {
  AttachmentContext,
  AttachmentDeleteContext,
  IssueLink,
  JiraSyncConfig,
  OutboxItem,
  SyncCredential,
} from "../types";
import { kaneoApi } from "./api-client";

export type ResolvedContext = {
  config: JiraSyncConfig;
  issueLink: IssueLink | null;
  credential: SyncCredential;
  attachment: AttachmentContext | null;
  attachmentDelete: AttachmentDeleteContext | null;
};

/**
 * Decide what to do when an operation has no linked Jira issue yet.
 *
 * - When issue creation is enabled for new tasks, the link is almost certainly
 *   still being created — `create_issue` is enqueued first but may be in retry
 *   backoff, during which a follow-up (field/assign/attachment) can be claimed
 *   ahead of it. Retry so the operation applies once the issue exists, instead
 *   of silently dropping the create-time change.
 * - When issue creation is disabled, the task is simply not synced to Jira, so
 *   there is nothing to do.
 */
export function noIssueLinkResult(config: JiraSyncConfig): HandlerResult {
  if (config.createIssueOnTaskCreated === false) {
    return { status: "done" };
  }
  return {
    status: "retry",
    error: "Linked Jira issue not created yet; waiting for create_issue",
  };
}

/**
 * WORKER-TOKEN: resolve everything a project-scoped operation needs and enforce
 * the "no fallback" credential rule. Any missing/invalid credential or config
 * fails closed to dead-letter (which triggers a Slack alert in the worker loop)
 * rather than silently syncing under the wrong identity.
 */
export async function resolveSyncContext(
  item: OutboxItem,
): Promise<
  { ok: true; context: ResolvedContext } | { ok: false; result: HandlerResult }
> {
  const context = await kaneoApi.getItemContext(item.id);

  if (!context) {
    return {
      ok: false,
      result: {
        status: "dead",
        error: "Outbox item context not found",
        code: "unknown",
      },
    };
  }

  if (!context.config) {
    return {
      ok: false,
      result: {
        status: "dead",
        error: "Jira integration config missing or removed",
        code: "unknown",
      },
    };
  }

  if (!item.actorUserId) {
    return {
      ok: false,
      result: {
        status: "dead",
        error: "Missing actor_user_id; cannot resolve a Jira credential",
        code: "missing_account_mapping",
      },
    };
  }

  if (!context.credential) {
    return {
      ok: false,
      result: {
        status: "dead",
        error: `Actor has no Jira credential for ${context.config.siteUrl}`,
        code: "missing_account_mapping",
      },
    };
  }

  if (!context.credential.isValid) {
    return {
      ok: false,
      result: {
        status: "dead",
        error: "Actor's Jira credential is invalid (re-connect required)",
        code: "missing_account_mapping",
      },
    };
  }

  if (!context.credential.apiToken) {
    return {
      ok: false,
      result: {
        status: "dead",
        error: "Failed to decrypt the actor's Jira API token",
        code: "missing_account_mapping",
      },
    };
  }

  return {
    ok: true,
    context: {
      config: context.config,
      issueLink: context.issueLink,
      credential: context.credential,
      attachment: context.attachment ?? null,
      attachmentDelete: context.attachmentDelete ?? null,
    },
  };
}
