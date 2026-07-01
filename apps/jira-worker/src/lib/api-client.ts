import { workerConfig } from "../config";
import type {
  CredentialValidationResult,
  IssueLink,
  LookupRequest,
  OutboxItem,
  OutboxItemContext,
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

  // The API serves JSON on success, but Hono's HTTPException returns a plain
  // text body (e.g. "JIRA_WORKER_SERVICE_TOKEN is not configured"). Parse
  // defensively so a non-JSON error body surfaces the real status/message
  // instead of throwing an opaque SyntaxError.
  let data: T | null = null;
  let parseError: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text) as T;
    } catch (error) {
      parseError = error;
    }
  }

  // 404 is a valid, expected outcome for some calls (e.g. credential deleted);
  // callers decide what to do. Any other non-2xx is a hard failure.
  if (!response.ok && response.status !== 404) {
    const message =
      (data as { message?: string } | null)?.message ??
      (text || `Kaneo API ${method} ${path} failed (HTTP ${response.status})`);
    throw new KaneoApiError(response.status, message);
  }

  // 2xx but the body was not valid JSON — that's a real (unexpected) problem.
  if (parseError) {
    throw new KaneoApiError(
      response.status,
      `Kaneo API ${method} ${path} returned a non-JSON body: ${text.slice(0, 120)}`,
    );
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

  // Returns the resulting state: "pending" when rescheduled, or "dead" when the
  // API dead-lettered it because max attempts were exhausted.
  async retry(
    id: string,
    error: string,
    retryDelayMs: number,
  ): Promise<"pending" | "dead"> {
    const { data } = await request<{ status: "pending" | "dead" }>(
      "POST",
      `/jira/sync/items/${id}/retry`,
      { error, retryDelayMs },
    );
    return data?.status ?? "pending";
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

  async getItemContext(id: string): Promise<OutboxItemContext | null> {
    const { status, data } = await request<OutboxItemContext>(
      "GET",
      `/jira/sync/items/${id}/context`,
    );
    if (status === 404) {
      return null;
    }
    return data;
  },

  async recordIssueLink(id: string, link: IssueLink): Promise<void> {
    await request("POST", `/jira/sync/items/${id}/issue-link`, link);
  },

  /**
   * Stream an attachment's bytes from the API (which owns object storage). The
   * worker stays storage-less: it never touches S3 directly. Returns null on
   * 404 (asset deleted / not an attachment item).
   */
  async getAttachmentFile(id: string): Promise<{
    blob: Blob;
    filename: string;
    contentType: string;
  } | null> {
    const response = await fetch(
      `${workerConfig.kaneoApiBaseUrl}/jira/sync/items/${id}/attachment-file`,
      {
        method: "GET",
        headers: { authorization: `Bearer ${workerConfig.serviceToken}` },
        signal: AbortSignal.timeout(workerConfig.attachmentTimeoutMs),
      },
    );

    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw new KaneoApiError(
        response.status,
        `Kaneo API GET attachment-file failed (HTTP ${response.status})`,
      );
    }

    const headerName = response.headers.get("x-attachment-filename");
    const filename = headerName ? decodeURIComponent(headerName) : "attachment";
    const contentType =
      response.headers.get("content-type") || "application/octet-stream";
    const blob = await response.blob();
    return { blob, filename, contentType };
  },

  async recordAttachmentLink(
    id: string,
    link: { jiraAttachmentId: string; url: string; filename: string },
  ): Promise<void> {
    await request("POST", `/jira/sync/items/${id}/attachment-link`, link);
  },

  /**
   * Remove the recorded Jira attachment link after the worker deleted the
   * attachment in Jira, so the mapping does not linger once the file is gone.
   */
  async deleteAttachmentLink(id: string): Promise<void> {
    await request("POST", `/jira/sync/items/${id}/attachment-unlink`, {});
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

  async claimNextLookup(workerId: string): Promise<LookupRequest | null> {
    const { data } = await request<{ lookup: LookupRequest | null }>(
      "POST",
      "/jira/sync/lookups/claim",
      { workerId },
    );
    return data?.lookup ?? null;
  },

  async completeLookup(id: string, result: unknown): Promise<void> {
    await request("POST", `/jira/sync/lookups/${id}/complete`, { result });
  },

  async failLookup(id: string, error: string): Promise<void> {
    await request("POST", `/jira/sync/lookups/${id}/fail`, { error });
  },
};
