import { and, asc, eq, isNull, lte, or, sql } from "drizzle-orm";
import db from "../database";
import {
  assetTable,
  externalLinkTable,
  integrationTable,
  jiraLookupRequestTable,
  jiraSyncOutboxTable,
  jiraUserCredentialTable,
  projectTable,
  taskTable,
  userTable,
} from "../database/schema";
import { decryptSecret } from "../notification-preferences/secrets";
import type { JiraConfig } from "../plugins/jira/config";

// External links created for a Jira issue use this resource type so they can be
// distinguished from GitHub/Gitea issue links on the same task.
export const JIRA_ISSUE_RESOURCE_TYPE = "jira_issue";

// External links recording a synced attachment. `externalId` holds the Kaneo
// asset id (the idempotency key), `metadata` the Jira attachment id. Distinct
// from JIRA_ISSUE_RESOURCE_TYPE so the two never collide on a task.
export const JIRA_ATTACHMENT_RESOURCE_TYPE = "jira_attachment";

function normalizeSiteUrl(siteUrl: string): string {
  return siteUrl.trim().replace(/\/+$/, "");
}

/**
 * Server-side counterparts of the operations the Jira worker used to perform
 * directly against PostgreSQL. The worker now reaches these through the
 * service-token protected `/jira/sync` API, so the DB (and the encryption key)
 * never have to be exposed to the worker's network (see solution §5/§10).
 */

const OUTBOX_STATUS = {
  pending: "pending",
  processing: "processing",
  done: "done",
  dead: "dead",
} as const;

// Minimal retry placeholder (matches the EPIC 0 worker behaviour); full
// transient/permanent classification + backoff lands in EPIC 2 (WORKER-RETRY).
const DEFAULT_RETRY_DELAY_MS = 5000;

export type OutboxItemDto = typeof jiraSyncOutboxTable.$inferSelect;

/**
 * The actor (Kaneo user) who triggered the change, resolved server-side so the
 * DB-less worker can show a human-friendly identity (e.g. in dead-letter Slack
 * alerts) instead of an opaque user id. `null` when the item has no actor or
 * the user has been deleted.
 */
export type OutboxActor = {
  id: string;
  name: string;
  email: string;
};

export type ClaimedOutboxItem = OutboxItemDto & {
  actor: OutboxActor | null;
  // Resolved server-side so the DB-less worker can build a valid deep link back
  // to the task (`/dashboard/workspace/:workspaceId/project/:projectId/task/:taskId`)
  // in dead-letter Slack alerts. `null` when the task/project no longer exists.
  projectId: string | null;
  workspaceId: string | null;
};

async function resolveActor(
  userId: string | null,
): Promise<OutboxActor | null> {
  if (!userId) {
    return null;
  }
  const user = await db.query.userTable.findFirst({
    where: eq(userTable.id, userId),
    columns: { id: true, name: true, email: true },
  });
  return user ?? null;
}

/**
 * Resolve the task's project + workspace so the worker can construct a valid
 * Kaneo deep link in alerts. Returns nulls when the task (or its project) has
 * been deleted, in which case the alert simply omits the link.
 */
async function resolveTaskLocation(
  taskId: string | null,
): Promise<{ projectId: string | null; workspaceId: string | null }> {
  if (!taskId) {
    return { projectId: null, workspaceId: null };
  }
  const [row] = await db
    .select({
      projectId: taskTable.projectId,
      workspaceId: projectTable.workspaceId,
    })
    .from(taskTable)
    .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
    .where(eq(taskTable.id, taskId))
    .limit(1);

  return {
    projectId: row?.projectId ?? null,
    workspaceId: row?.workspaceId ?? null,
  };
}

/**
 * Atomically claim the next due outbox item.
 *
 * Concurrency safety (DoD: "nhiều worker không xử lý trùng"):
 * - `FOR UPDATE SKIP LOCKED` lets parallel workers grab different rows.
 * - Flipping status to `processing` in the same transaction prevents the row
 *   from being re-claimed after the row lock is released.
 * - The `NOT EXISTS` guard enforces a per-task lock: we never claim a task
 *   that already has an item being processed, preserving per-task ordering.
 */
export async function claimNextOutboxItem(
  workerId: string,
): Promise<ClaimedOutboxItem | null> {
  const claimedItem = await db.transaction(async (tx) => {
    const [candidate] = await tx
      .select({ id: jiraSyncOutboxTable.id })
      .from(jiraSyncOutboxTable)
      .where(
        and(
          eq(jiraSyncOutboxTable.status, OUTBOX_STATUS.pending),
          or(
            isNull(jiraSyncOutboxTable.nextRetryAt),
            lte(jiraSyncOutboxTable.nextRetryAt, new Date()),
          ),
          sql`not exists (
            select 1 from jira_sync_outbox as locked_task
            where locked_task.task_id = ${jiraSyncOutboxTable.taskId}
            and locked_task.status = ${OUTBOX_STATUS.processing}
          )`,
        ),
      )
      .orderBy(asc(jiraSyncOutboxTable.createdAt))
      .limit(1)
      .for("update", { skipLocked: true });

    if (!candidate) {
      return null;
    }

    const [claimed] = await tx
      .update(jiraSyncOutboxTable)
      .set({
        status: OUTBOX_STATUS.processing,
        lockedBy: workerId,
        lockedAt: new Date(),
      })
      .where(eq(jiraSyncOutboxTable.id, candidate.id))
      .returning();

    return claimed ?? null;
  });

  if (!claimedItem) {
    return null;
  }

  // Enrich with the actor's display identity so the worker can show
  // "Name (email)" in alerts without touching the database itself, plus the
  // task's project/workspace so the worker can build a valid deep link.
  const actor = await resolveActor(claimedItem.actorUserId);
  const { projectId, workspaceId } = await resolveTaskLocation(
    claimedItem.taskId,
  );
  return { ...claimedItem, actor, projectId, workspaceId };
}

export async function completeOutboxItem(id: string): Promise<boolean> {
  const updated = await db
    .update(jiraSyncOutboxTable)
    .set({
      status: OUTBOX_STATUS.done,
      lastError: null,
      lockedBy: null,
      lockedAt: null,
    })
    .where(eq(jiraSyncOutboxTable.id, id))
    .returning({ id: jiraSyncOutboxTable.id });

  return updated.length > 0;
}

export async function deadLetterOutboxItem(
  id: string,
  error: string,
): Promise<boolean> {
  const item = await db.query.jiraSyncOutboxTable.findFirst({
    where: eq(jiraSyncOutboxTable.id, id),
  });

  if (!item) {
    return false;
  }

  await db
    .update(jiraSyncOutboxTable)
    .set({
      status: OUTBOX_STATUS.dead,
      attempts: item.attempts + 1,
      lastError: error,
      lockedBy: null,
      lockedAt: null,
    })
    .where(eq(jiraSyncOutboxTable.id, id));

  return true;
}

/**
 * Schedule a retry, or dead-letter the item once attempts are exhausted. This
 * is the server-side home of the worker's former `scheduleRetryOrDead`.
 */
export async function retryOutboxItem(
  id: string,
  error: string,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
): Promise<"pending" | "dead" | "not_found"> {
  const item = await db.query.jiraSyncOutboxTable.findFirst({
    where: eq(jiraSyncOutboxTable.id, id),
  });

  if (!item) {
    return "not_found";
  }

  const attempts = item.attempts + 1;

  if (attempts >= item.maxAttempts) {
    await db
      .update(jiraSyncOutboxTable)
      .set({
        status: OUTBOX_STATUS.dead,
        attempts,
        lastError: error,
        lockedBy: null,
        lockedAt: null,
      })
      .where(eq(jiraSyncOutboxTable.id, id));
    return "dead";
  }

  await db
    .update(jiraSyncOutboxTable)
    .set({
      status: OUTBOX_STATUS.pending,
      attempts,
      lastError: error,
      nextRetryAt: new Date(Date.now() + retryDelayMs),
      lockedBy: null,
      lockedAt: null,
    })
    .where(eq(jiraSyncOutboxTable.id, id));

  return "pending";
}

export type SyncCredential = {
  id: string;
  userId: string;
  siteUrl: string;
  jiraEmail: string;
  // Decrypted on the server so the worker never needs the encryption key.
  // `null` when the stored token cannot be decrypted.
  apiToken: string | null;
  jiraAccountId: string | null;
  isValid: boolean;
};

type CredentialRow = typeof jiraUserCredentialTable.$inferSelect;

function toSyncCredential(credential: CredentialRow): SyncCredential {
  let apiToken: string | null = null;
  try {
    apiToken = decryptSecret(credential.apiTokenEncrypted) ?? null;
  } catch {
    apiToken = null;
  }

  return {
    id: credential.id,
    userId: credential.userId,
    siteUrl: credential.siteUrl,
    jiraEmail: credential.jiraEmail,
    apiToken,
    jiraAccountId: credential.jiraAccountId,
    isValid: credential.isValid,
  };
}

export async function getSyncCredential(
  id: string,
): Promise<SyncCredential | null> {
  const credential = await db.query.jiraUserCredentialTable.findFirst({
    where: eq(jiraUserCredentialTable.id, id),
  });

  return credential ? toSyncCredential(credential) : null;
}

/**
 * Resolve the credential of the user who triggered a change (the "actor"),
 * scoped to the project's Jira site. There is no fallback to another user's
 * token (WORKER-TOKEN): if the actor has no valid credential for this site the
 * sync operation must fail closed.
 */
export async function getSyncCredentialByActor(
  userId: string,
  siteUrl: string,
): Promise<SyncCredential | null> {
  const credential = await db.query.jiraUserCredentialTable.findFirst({
    where: and(
      eq(jiraUserCredentialTable.userId, userId),
      eq(jiraUserCredentialTable.siteUrl, normalizeSiteUrl(siteUrl)),
    ),
  });

  return credential ? toSyncCredential(credential) : null;
}

export async function recordCredentialValidation(
  id: string,
  result: {
    isValid: boolean;
    jiraAccountId?: string | null;
    displayName?: string | null;
    lastError?: string | null;
  },
): Promise<boolean> {
  const updated = await db
    .update(jiraUserCredentialTable)
    .set({
      isValid: result.isValid,
      jiraAccountId: result.jiraAccountId ?? null,
      displayName: result.displayName ?? null,
      lastValidatedAt: new Date(),
      lastError: result.lastError ?? null,
      updatedAt: new Date(),
    })
    .where(eq(jiraUserCredentialTable.id, id))
    .returning({ id: jiraUserCredentialTable.id });

  return updated.length > 0;
}

export type IssueLink = {
  externalId: string;
  url: string;
  title: string | null;
};

/**
 * Everything a worker needs to process a project-scoped sync operation
 * (create_issue / transition), resolved server-side so the worker stays
 * DB-less and never holds the encryption key:
 * - `config`: the project's parsed Jira integration config (or null if the
 *   integration was removed / is not a Jira integration).
 * - `issueLink`: the existing Jira issue linked to this task, if any. Drives
 *   create_issue idempotency and is the issue key used for transitions.
 * - `credential`: the actor's decrypted Jira credential for this site, or null
 *   when it is missing (→ dead-letter, no fallback).
 */
/**
 * Resolved attachment metadata for an `attachment` operation. `alreadySynced`
 * is true when this asset already has a recorded Jira attachment link, so the
 * worker can skip re-uploading (idempotency). Null for non-attachment items or
 * when the asset no longer exists.
 */
export type AttachmentContext = {
  assetId: string;
  filename: string;
  mimeType: string;
  alreadySynced: boolean;
};

/**
 * Resolved context for an `attachment_delete` operation. `jiraAttachmentId` is
 * the recorded Jira attachment id to delete, or null when no link exists (the
 * asset was never synced, or was already deleted) — in which case the worker
 * treats the delete as a no-op.
 */
export type AttachmentDeleteContext = {
  assetId: string;
  jiraAttachmentId: string | null;
};

export type OutboxItemContext = {
  config: JiraConfig | null;
  issueLink: IssueLink | null;
  credential: SyncCredential | null;
  attachment: AttachmentContext | null;
  attachmentDelete: AttachmentDeleteContext | null;
};

export async function getOutboxItemContext(
  id: string,
): Promise<OutboxItemContext | null> {
  const item = await db.query.jiraSyncOutboxTable.findFirst({
    where: eq(jiraSyncOutboxTable.id, id),
  });

  if (!item) {
    return null;
  }

  let config: JiraConfig | null = null;
  if (item.integrationId) {
    const integration = await db.query.integrationTable.findFirst({
      where: and(
        eq(integrationTable.id, item.integrationId),
        eq(integrationTable.type, "jira"),
      ),
    });
    if (integration) {
      try {
        config = JSON.parse(integration.config) as JiraConfig;
      } catch {
        config = null;
      }
    }
  }

  let issueLink: IssueLink | null = null;
  if (item.taskId && item.integrationId) {
    const link = await db.query.externalLinkTable.findFirst({
      where: and(
        eq(externalLinkTable.taskId, item.taskId),
        eq(externalLinkTable.integrationId, item.integrationId),
        eq(externalLinkTable.resourceType, JIRA_ISSUE_RESOURCE_TYPE),
      ),
    });
    if (link) {
      issueLink = {
        externalId: link.externalId,
        url: link.url,
        title: link.title,
      };
    }
  }

  let credential: SyncCredential | null = null;
  if (item.actorUserId && config?.siteUrl) {
    credential = await getSyncCredentialByActor(
      item.actorUserId,
      config.siteUrl,
    );
  }

  let attachment: AttachmentContext | null = null;
  if (item.operation === "attachment") {
    const assetId = (item.payload as { assetId?: unknown }).assetId;
    if (typeof assetId === "string" && assetId) {
      const asset = await db.query.assetTable.findFirst({
        where: eq(assetTable.id, assetId),
        columns: { id: true, filename: true, mimeType: true },
      });

      if (asset) {
        let alreadySynced = false;
        if (item.integrationId && item.taskId) {
          const existing = await db.query.externalLinkTable.findFirst({
            where: and(
              eq(externalLinkTable.taskId, item.taskId),
              eq(externalLinkTable.integrationId, item.integrationId),
              eq(externalLinkTable.resourceType, JIRA_ATTACHMENT_RESOURCE_TYPE),
              eq(externalLinkTable.externalId, asset.id),
            ),
          });
          alreadySynced = Boolean(existing);
        }

        attachment = {
          assetId: asset.id,
          filename: asset.filename,
          mimeType: asset.mimeType,
          alreadySynced,
        };
      }
    }
  }

  let attachmentDelete: AttachmentDeleteContext | null = null;
  if (item.operation === "attachment_delete") {
    const assetId = (item.payload as { assetId?: unknown }).assetId;
    if (typeof assetId === "string" && assetId) {
      let jiraAttachmentId: string | null = null;
      if (item.integrationId && item.taskId) {
        const link = await db.query.externalLinkTable.findFirst({
          where: and(
            eq(externalLinkTable.taskId, item.taskId),
            eq(externalLinkTable.integrationId, item.integrationId),
            eq(externalLinkTable.resourceType, JIRA_ATTACHMENT_RESOURCE_TYPE),
            eq(externalLinkTable.externalId, assetId),
          ),
          columns: { metadata: true },
        });
        jiraAttachmentId = link?.metadata ?? null;
      }

      attachmentDelete = { assetId, jiraAttachmentId };
    }
  }

  return { config, issueLink, credential, attachment, attachmentDelete };
}

/**
 * Persist the Jira issue that the worker created for a task. Idempotent: a
 * retried create_issue (same external id) updates the existing link instead of
 * inserting a duplicate, so issue creation never doubles up.
 */
export async function recordIssueLink(
  itemId: string,
  link: IssueLink,
): Promise<boolean> {
  const item = await db.query.jiraSyncOutboxTable.findFirst({
    where: eq(jiraSyncOutboxTable.id, itemId),
  });

  if (!item?.taskId || !item.integrationId) {
    return false;
  }

  const existing = await db.query.externalLinkTable.findFirst({
    where: and(
      eq(externalLinkTable.taskId, item.taskId),
      eq(externalLinkTable.integrationId, item.integrationId),
      eq(externalLinkTable.resourceType, JIRA_ISSUE_RESOURCE_TYPE),
    ),
  });

  if (existing) {
    await db
      .update(externalLinkTable)
      .set({
        externalId: link.externalId,
        url: link.url,
        title: link.title,
        updatedAt: new Date(),
      })
      .where(eq(externalLinkTable.id, existing.id));
    return true;
  }

  await db.insert(externalLinkTable).values({
    taskId: item.taskId,
    integrationId: item.integrationId,
    resourceType: JIRA_ISSUE_RESOURCE_TYPE,
    externalId: link.externalId,
    url: link.url,
    title: link.title,
  });

  return true;
}

/**
 * The asset bytes pointer + metadata for an `attachment` outbox item, used by
 * the streaming endpoint to fetch the file from object storage. Null when the
 * item is not an attachment op or the asset has been deleted.
 */
export type OutboxAttachmentAsset = {
  objectKey: string;
  filename: string;
  mimeType: string;
};

export async function getOutboxAttachmentAsset(
  itemId: string,
): Promise<OutboxAttachmentAsset | null> {
  const item = await db.query.jiraSyncOutboxTable.findFirst({
    where: eq(jiraSyncOutboxTable.id, itemId),
  });

  if (!item || item.operation !== "attachment") {
    return null;
  }

  const assetId = (item.payload as { assetId?: unknown }).assetId;
  if (typeof assetId !== "string" || !assetId) {
    return null;
  }

  const asset = await db.query.assetTable.findFirst({
    where: eq(assetTable.id, assetId),
    columns: { objectKey: true, filename: true, mimeType: true },
  });

  return asset
    ? {
        objectKey: asset.objectKey,
        filename: asset.filename,
        mimeType: asset.mimeType,
      }
    : null;
}

/**
 * Persist the Jira attachment created for the item's asset. Idempotent: a
 * retried upload (same asset id) updates the existing link instead of inserting
 * a duplicate, so the recorded link never doubles up.
 */
export async function recordAttachmentLink(
  itemId: string,
  link: { jiraAttachmentId: string; url: string; filename: string },
): Promise<boolean> {
  const item = await db.query.jiraSyncOutboxTable.findFirst({
    where: eq(jiraSyncOutboxTable.id, itemId),
  });

  if (!item?.taskId || !item.integrationId) {
    return false;
  }

  const assetId = (item.payload as { assetId?: unknown }).assetId;
  if (typeof assetId !== "string" || !assetId) {
    return false;
  }

  const existing = await db.query.externalLinkTable.findFirst({
    where: and(
      eq(externalLinkTable.taskId, item.taskId),
      eq(externalLinkTable.integrationId, item.integrationId),
      eq(externalLinkTable.resourceType, JIRA_ATTACHMENT_RESOURCE_TYPE),
      eq(externalLinkTable.externalId, assetId),
    ),
  });

  if (existing) {
    await db
      .update(externalLinkTable)
      .set({
        url: link.url,
        title: link.filename,
        metadata: link.jiraAttachmentId,
        updatedAt: new Date(),
      })
      .where(eq(externalLinkTable.id, existing.id));
    return true;
  }

  await db.insert(externalLinkTable).values({
    taskId: item.taskId,
    integrationId: item.integrationId,
    resourceType: JIRA_ATTACHMENT_RESOURCE_TYPE,
    externalId: assetId,
    url: link.url,
    title: link.filename,
    metadata: link.jiraAttachmentId,
  });

  return true;
}

/**
 * Remove the recorded Jira attachment link for an `attachment_delete` item's
 * asset, called once the worker has deleted the attachment in Jira. Idempotent:
 * a missing link (already cleared) is treated as success so a retry never fails.
 * Returns false only when the item itself is missing or not task-scoped.
 */
export async function deleteAttachmentLink(itemId: string): Promise<boolean> {
  const item = await db.query.jiraSyncOutboxTable.findFirst({
    where: eq(jiraSyncOutboxTable.id, itemId),
  });

  if (!item?.taskId || !item.integrationId) {
    return false;
  }

  const assetId = (item.payload as { assetId?: unknown }).assetId;
  if (typeof assetId !== "string" || !assetId) {
    return false;
  }

  await db
    .delete(externalLinkTable)
    .where(
      and(
        eq(externalLinkTable.taskId, item.taskId),
        eq(externalLinkTable.integrationId, item.integrationId),
        eq(externalLinkTable.resourceType, JIRA_ATTACHMENT_RESOURCE_TYPE),
        eq(externalLinkTable.externalId, assetId),
      ),
    );

  return true;
}

/* -------------------------------------------------------------------------- */
/* Interactive Jira lookups (project / issue-type pickers)                    */
/*                                                                            */
/* These are processed via the same pull model as the outbox: the worker      */
/* claims a pending lookup, calls Jira, and writes the result back. The       */
/* browser polls the result. This keeps all Jira access on the worker and     */
/* avoids any inbound API → worker connection (worker can sit behind NAT).    */
/* -------------------------------------------------------------------------- */

const LOOKUP_STATUS = {
  pending: "pending",
  processing: "processing",
  done: "done",
  error: "error",
} as const;

export type LookupType = "projects" | "issue_types";

/**
 * What the worker needs to perform a lookup: the lookup id, what to fetch, and
 * which credential to use (the worker fetches + decrypts the token via the
 * existing `/jira/sync/credentials/:id` endpoint).
 */
export type LookupRequestDto = {
  id: string;
  type: LookupType;
  projectKey: string | null;
  credentialId: string;
};

export async function claimNextLookupRequest(
  workerId: string,
): Promise<LookupRequestDto | null> {
  return db.transaction(async (tx) => {
    const [candidate] = await tx
      .select({ id: jiraLookupRequestTable.id })
      .from(jiraLookupRequestTable)
      .where(eq(jiraLookupRequestTable.status, LOOKUP_STATUS.pending))
      .orderBy(asc(jiraLookupRequestTable.createdAt))
      .limit(1)
      .for("update", { skipLocked: true });

    if (!candidate) {
      return null;
    }

    const [claimed] = await tx
      .update(jiraLookupRequestTable)
      .set({
        status: LOOKUP_STATUS.processing,
        lockedBy: workerId,
        lockedAt: new Date(),
      })
      .where(eq(jiraLookupRequestTable.id, candidate.id))
      .returning({
        id: jiraLookupRequestTable.id,
        type: jiraLookupRequestTable.type,
        projectKey: jiraLookupRequestTable.projectKey,
        credentialId: jiraLookupRequestTable.credentialId,
      });

    if (!claimed) {
      return null;
    }

    return {
      id: claimed.id,
      type: claimed.type as LookupType,
      projectKey: claimed.projectKey,
      credentialId: claimed.credentialId,
    };
  });
}

export async function completeLookupRequest(
  id: string,
  result: unknown,
): Promise<boolean> {
  const updated = await db
    .update(jiraLookupRequestTable)
    .set({
      status: LOOKUP_STATUS.done,
      result,
      error: null,
      lockedBy: null,
      lockedAt: null,
    })
    .where(eq(jiraLookupRequestTable.id, id))
    .returning({ id: jiraLookupRequestTable.id });

  return updated.length > 0;
}

export async function failLookupRequest(
  id: string,
  error: string,
): Promise<boolean> {
  const updated = await db
    .update(jiraLookupRequestTable)
    .set({
      status: LOOKUP_STATUS.error,
      error,
      lockedBy: null,
      lockedAt: null,
    })
    .where(eq(jiraLookupRequestTable.id, id))
    .returning({ id: jiraLookupRequestTable.id });

  return updated.length > 0;
}
