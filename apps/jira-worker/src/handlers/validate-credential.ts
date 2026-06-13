import { kaneoApi } from "../lib/api-client";
import type { OutboxItem } from "../types";
import type { HandlerResult } from "./index";

type MyselfResponse = {
  accountId?: string;
  displayName?: string;
};

function getCredentialId(item: OutboxItem): string | null {
  const payload = item.payload as { credentialId?: unknown };
  return typeof payload?.credentialId === "string"
    ? payload.credentialId
    : null;
}

/**
 * WORKER-VAL: validate a stored Jira credential by calling `GET /myself`.
 *
 * The credential (with its token decrypted server-side) is fetched from the
 * Kaneo API, and the validation result is reported back the same way — the
 * worker never touches PostgreSQL or the encryption key.
 *
 * Result recording vs. outbox status:
 * - Reachable Jira (valid/invalid token) → record result on the credential and
 *   return `done`; the validation itself completed.
 * - Transient failures (network/VPN, 429, 5xx) → `retry`.
 */
export const validateCredential = async (
  item: OutboxItem,
): Promise<HandlerResult> => {
  const credentialId = getCredentialId(item);
  if (!credentialId) {
    return {
      status: "dead",
      error: "validate_credential: missing credentialId in payload",
    };
  }

  const credential = await kaneoApi.getCredential(credentialId);
  if (!credential) {
    // Credential was deleted before validation ran — nothing to validate.
    return { status: "done" };
  }

  if (!credential.apiToken) {
    await kaneoApi.reportValidation(credentialId, {
      isValid: false,
      lastError: "Failed to decrypt stored Jira API token",
    });
    return { status: "done" };
  }

  const url = `${credential.siteUrl.replace(/\/+$/, "")}/rest/api/3/myself`;
  const auth = Buffer.from(
    `${credential.jiraEmail}:${credential.apiToken}`,
  ).toString("base64");

  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        Authorization: `Basic ${auth}`,
        Accept: "application/json",
      },
    });
  } catch (error) {
    return {
      status: "retry",
      error: error instanceof Error ? error.message : String(error),
    };
  }

  if (response.ok) {
    const body = (await response.json()) as MyselfResponse;
    await kaneoApi.reportValidation(credentialId, {
      isValid: true,
      jiraAccountId: body.accountId ?? null,
      displayName: body.displayName ?? null,
      lastError: null,
    });
    return { status: "done" };
  }

  // Transient: rate limit or server-side errors → retry with backoff.
  if (response.status === 429 || response.status >= 500) {
    return {
      status: "retry",
      error: `Jira validation transient error (HTTP ${response.status})`,
    };
  }

  // Permanent credential/site problem (401/403/404/other 4xx): record + done.
  await kaneoApi.reportValidation(credentialId, {
    isValid: false,
    lastError: `Jira validation failed (HTTP ${response.status})`,
  });
  return { status: "done" };
};
