import { and, eq, lt } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../database";
import {
  jiraLookupRequestTable,
  jiraSyncOutboxTable,
  jiraUserCredentialTable,
} from "../database/schema";
import { encryptSecret } from "../notification-preferences/secrets";

/**
 * Public, token-free view of a user's Jira connection. The encrypted API
 * token never leaves the server, so it is intentionally absent here.
 */
export type JiraCredentialStatus = {
  connected: boolean;
  siteUrl: string | null;
  jiraEmail: string | null;
  isValid: boolean;
  displayName: string | null;
  jiraAccountId: string | null;
  lastValidatedAt: string | null;
  lastError: string | null;
};

const DISCONNECTED: JiraCredentialStatus = {
  connected: false,
  siteUrl: null,
  jiraEmail: null,
  isValid: false,
  displayName: null,
  jiraAccountId: null,
  lastValidatedAt: null,
  lastError: null,
};

function normalizeSiteUrl(siteUrl: string): string {
  return siteUrl.trim().replace(/\/+$/, "");
}

export async function getJiraCredentialStatus(
  userId: string,
): Promise<JiraCredentialStatus> {
  const credential = await db.query.jiraUserCredentialTable.findFirst({
    where: eq(jiraUserCredentialTable.userId, userId),
  });

  if (!credential) {
    return DISCONNECTED;
  }

  return {
    connected: true,
    siteUrl: credential.siteUrl,
    jiraEmail: credential.jiraEmail,
    isValid: credential.isValid,
    displayName: credential.displayName,
    jiraAccountId: credential.jiraAccountId,
    lastValidatedAt: credential.lastValidatedAt?.toISOString() ?? null,
    lastError: credential.lastError,
  };
}

/**
 * Store (or replace) the user's Jira credential, encrypt the token, and enqueue
 * a `validate_credential` outbox item. Validation requires calling Jira, which
 * only the worker (inside the VPN) does — so the API never touches Jira here.
 */
export async function saveJiraCredential(
  userId: string,
  input: { siteUrl: string; jiraEmail: string; apiToken: string },
): Promise<JiraCredentialStatus> {
  const siteUrl = normalizeSiteUrl(input.siteUrl);
  const encrypted = encryptSecret(input.apiToken);

  if (!encrypted) {
    throw new HTTPException(400, { message: "Jira API token is required" });
  }

  const existing = await db.query.jiraUserCredentialTable.findFirst({
    where: and(
      eq(jiraUserCredentialTable.userId, userId),
      eq(jiraUserCredentialTable.siteUrl, siteUrl),
    ),
  });

  // Transactional Outbox: persist the credential and enqueue its validation in
  // a single transaction so we never end up with a saved credential that has no
  // validate_credential item (which would leave the UI stuck "Validating...").
  await db.transaction(async (tx) => {
    let credentialId: string;

    if (existing) {
      const [updated] = await tx
        .update(jiraUserCredentialTable)
        .set({
          jiraEmail: input.jiraEmail,
          apiTokenEncrypted: encrypted,
          isValid: false,
          jiraAccountId: null,
          displayName: null,
          lastError: null,
          lastValidatedAt: null,
          updatedAt: new Date(),
        })
        .where(eq(jiraUserCredentialTable.id, existing.id))
        .returning({ id: jiraUserCredentialTable.id });

      if (!updated) {
        throw new HTTPException(500, {
          message: "Failed to update Jira credential",
        });
      }
      credentialId = updated.id;
    } else {
      const [created] = await tx
        .insert(jiraUserCredentialTable)
        .values({
          userId,
          siteUrl,
          jiraEmail: input.jiraEmail,
          apiTokenEncrypted: encrypted,
          isValid: false,
        })
        .returning({ id: jiraUserCredentialTable.id });

      if (!created) {
        throw new HTTPException(500, {
          message: "Failed to create Jira credential",
        });
      }
      credentialId = created.id;
    }

    await tx.insert(jiraSyncOutboxTable).values({
      actorUserId: userId,
      operation: "validate_credential",
      payload: { credentialId, siteUrl },
      dedupeKey: `validate_credential:${credentialId}`,
    });
  });

  return getJiraCredentialStatus(userId);
}

export async function deleteJiraCredential(userId: string): Promise<void> {
  await db
    .delete(jiraUserCredentialTable)
    .where(eq(jiraUserCredentialTable.userId, userId));
}

export type JiraProjectSummary = {
  id: string;
  key: string;
  name: string;
};

export type JiraIssueTypeSummary = {
  id: string;
  name: string;
  subtask: boolean;
};

export type JiraLookupType = "projects" | "issue_types";

export type JiraLookupResult = {
  status: "pending" | "processing" | "done" | "error";
  result: unknown;
  error: string | null;
};

// Lookups are user-facing and ephemeral; prune rows older than this so the
// queue never accumulates (no scheduler needed — we prune opportunistically on
// each new request).
const LOOKUP_TTL_MS = 10 * 60 * 1000;

/**
 * Resolve the id of the calling user's Jira credential (no token needed here).
 * The worker fetches and decrypts the token itself when it performs the lookup.
 */
async function resolveCredentialId(
  userId: string,
  siteUrl?: string,
): Promise<string> {
  const credential = await db.query.jiraUserCredentialTable.findFirst({
    where: siteUrl
      ? and(
          eq(jiraUserCredentialTable.userId, userId),
          eq(jiraUserCredentialTable.siteUrl, normalizeSiteUrl(siteUrl)),
        )
      : eq(jiraUserCredentialTable.userId, userId),
    columns: { id: true },
  });

  if (!credential) {
    throw new HTTPException(400, {
      message: "Connect your Jira account first (Settings → Account → Jira)",
    });
  }

  return credential.id;
}

/**
 * Enqueue an interactive Jira lookup for the worker to process (async pull).
 * The API never calls Jira itself; it records the request and returns its id so
 * the browser can poll for the result. Keeping Jira access on the worker means
 * Kaneo can run in the cloud while the worker sits behind NAT (no inbound
 * connection from the API to the worker is required).
 */
export async function createJiraLookup(
  userId: string,
  input: { type: JiraLookupType; projectKey?: string; siteUrl?: string },
): Promise<{ id: string }> {
  const credentialId = await resolveCredentialId(userId, input.siteUrl);

  // Opportunistic TTL prune so the queue stays small.
  await db
    .delete(jiraLookupRequestTable)
    .where(
      lt(
        jiraLookupRequestTable.createdAt,
        new Date(Date.now() - LOOKUP_TTL_MS),
      ),
    );

  const [created] = await db
    .insert(jiraLookupRequestTable)
    .values({
      userId,
      credentialId,
      type: input.type,
      projectKey: input.projectKey ?? null,
    })
    .returning({ id: jiraLookupRequestTable.id });

  if (!created) {
    throw new HTTPException(500, { message: "Failed to enqueue Jira lookup" });
  }

  return { id: created.id };
}

/**
 * Read the current state of a lookup, scoped to the requesting user so one user
 * cannot read another user's results. The browser polls this until the status
 * is no longer pending/processing.
 */
export async function getJiraLookup(
  userId: string,
  id: string,
): Promise<JiraLookupResult> {
  const lookup = await db.query.jiraLookupRequestTable.findFirst({
    where: and(
      eq(jiraLookupRequestTable.id, id),
      eq(jiraLookupRequestTable.userId, userId),
    ),
  });

  if (!lookup) {
    throw new HTTPException(404, { message: "Lookup not found" });
  }

  return {
    status: lookup.status as JiraLookupResult["status"],
    result: lookup.result ?? null,
    error: lookup.error,
  };
}
