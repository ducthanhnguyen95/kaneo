import type { HandlerResult } from "../handlers";
import type {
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
};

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
    },
  };
}
