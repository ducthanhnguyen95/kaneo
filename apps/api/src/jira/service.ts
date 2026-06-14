import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../database";
import {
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

function getWorkerLookupBaseUrl(): string {
  return (
    process.env.JIRA_WORKER_LOOKUP_URL?.trim() || "http://localhost:3001"
  ).replace(/\/+$/, "");
}

/**
 * Delegate an interactive Jira lookup to the worker. Keeping Jira access on the
 * worker (inside the VPN) means the API never makes outbound Jira calls — it
 * only talks to the worker over the shared service token, and the worker
 * resolves the decrypted credential + calls Jira on the user's behalf.
 */
async function callWorkerLookup<T>(
  path: string,
  body: Record<string, unknown>,
): Promise<T> {
  const token = process.env.JIRA_WORKER_SERVICE_TOKEN?.trim();
  if (!token) {
    throw new HTTPException(503, {
      message: "JIRA_WORKER_SERVICE_TOKEN is not configured",
    });
  }

  let response: Response;
  try {
    response = await fetch(`${getWorkerLookupBaseUrl()}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw new HTTPException(502, {
      message: `Could not reach the Jira worker: ${error instanceof Error ? error.message : String(error)}`,
    });
  }

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const message =
      (data as { message?: string } | null)?.message ??
      `Jira worker lookup failed (HTTP ${response.status})`;
    // Surface worker-side client errors (e.g. bad credentials) as-is.
    const status = response.status >= 400 && response.status < 500 ? 400 : 502;
    throw new HTTPException(status, { message });
  }

  return data as T;
}

/**
 * List the Jira projects the user can browse. The worker performs the paginated
 * project search (the non-paginated "get all projects" is deprecated) and Jira
 * returns only projects the user has Browse permission on.
 */
export async function listJiraProjects(
  userId: string,
  siteUrl?: string,
): Promise<JiraProjectSummary[]> {
  const credentialId = await resolveCredentialId(userId, siteUrl);
  return callWorkerLookup<JiraProjectSummary[]>("/lookup/projects", {
    credentialId,
  });
}

/**
 * List the issue types available in a Jira project, so the UI can offer a
 * "default issue type" picker instead of free text.
 */
export async function listJiraIssueTypes(
  userId: string,
  projectKey: string,
  siteUrl?: string,
): Promise<JiraIssueTypeSummary[]> {
  const credentialId = await resolveCredentialId(userId, siteUrl);
  return callWorkerLookup<JiraIssueTypeSummary[]>("/lookup/issue-types", {
    credentialId,
    projectKey,
  });
}
