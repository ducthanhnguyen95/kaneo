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
