import { workerConfig } from "../config";
import type {
  CredentialValidationResult,
  OutboxItem,
  SyncCredential,
} from "../types";

/**
 * Thin client for the Kaneo `/jira/sync` API. This replaces the worker's former
 * direct PostgreSQL access: claiming items, recording terminal states, and
 * resolving credentials all go through HTTP, authenticated with a service token.
 */

export class KaneoApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "KaneoApiError";
  }
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; data: T | null }> {
  const response = await fetch(`${workerConfig.kaneoApiBaseUrl}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${workerConfig.serviceToken}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const text = await response.text();
  const data = text ? (JSON.parse(text) as T) : null;

  // 404 is a valid, expected outcome for some calls (e.g. credential deleted);
  // callers decide what to do. Any other non-2xx is a hard failure.
  if (!response.ok && response.status !== 404) {
    const message =
      (data as { message?: string } | null)?.message ??
      `Kaneo API ${method} ${path} failed (HTTP ${response.status})`;
    throw new KaneoApiError(response.status, message);
  }

  return { status: response.status, data };
}

export const kaneoApi = {
  async claimNext(workerId: string): Promise<OutboxItem | null> {
    const { data } = await request<{ item: OutboxItem | null }>(
      "POST",
      "/jira/sync/claim",
      { workerId },
    );
    return data?.item ?? null;
  },

  async complete(id: string): Promise<void> {
    await request("POST", `/jira/sync/items/${id}/complete`, {});
  },

  async retry(id: string, error: string, retryDelayMs: number): Promise<void> {
    await request("POST", `/jira/sync/items/${id}/retry`, {
      error,
      retryDelayMs,
    });
  },

  async dead(id: string, error: string): Promise<void> {
    await request("POST", `/jira/sync/items/${id}/dead`, { error });
  },

  async getCredential(id: string): Promise<SyncCredential | null> {
    const { status, data } = await request<SyncCredential>(
      "GET",
      `/jira/sync/credentials/${id}`,
    );
    if (status === 404) {
      return null;
    }
    return data;
  },

  async reportValidation(
    id: string,
    result: CredentialValidationResult,
  ): Promise<void> {
    await request(
      "POST",
      `/jira/sync/credentials/${id}/validation-result`,
      result,
    );
  },
};
