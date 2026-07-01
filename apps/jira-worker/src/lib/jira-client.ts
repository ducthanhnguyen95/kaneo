import { workerConfig } from "../config";
import type { SyncCredential } from "../types";

/**
 * Minimal Jira Cloud REST v3 client. Every request runs under a specific user's
 * Basic auth (email + API token) so changes appear in Jira under that user's
 * identity. Only the calls EPIC 2 needs are implemented (create issue +
 * transitions); fields/comments/assignee come in later epics.
 */

export type JiraResponse<T> = {
  ok: boolean;
  status: number;
  retryAfterMs: number | null;
  data: T | null;
  errorText: string | null;
};

export type JiraTransition = {
  id: string;
  name: string;
  to?: { name?: string };
};

function buildAuthHeader(credential: SyncCredential): string {
  const token = credential.apiToken ?? "";
  return `Basic ${Buffer.from(`${credential.jiraEmail}:${token}`).toString("base64")}`;
}

function parseRetryAfter(header: string | null): number | null {
  if (!header) {
    return null;
  }
  const seconds = Number.parseInt(header, 10);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null;
}

async function jiraFetch<T>(
  siteUrl: string,
  credential: SyncCredential,
  path: string,
  init: { method: string; body?: unknown },
): Promise<JiraResponse<T>> {
  const url = `${siteUrl.replace(/\/+$/, "")}${path}`;
  const response = await fetch(url, {
    method: init.method,
    headers: {
      Authorization: buildAuthHeader(credential),
      Accept: "application/json",
      ...(init.body === undefined
        ? {}
        : { "Content-Type": "application/json" }),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    // A timed-out request aborts and throws, which handlers treat as transient.
    signal: AbortSignal.timeout(workerConfig.httpTimeoutMs),
  });

  const text = await response.text();
  let data: T | null = null;
  if (text) {
    try {
      data = JSON.parse(text) as T;
    } catch {
      data = null;
    }
  }

  return {
    ok: response.ok,
    status: response.status,
    retryAfterMs: parseRetryAfter(response.headers.get("retry-after")),
    data,
    errorText: response.ok ? null : text.slice(0, 300),
  };
}

export type CreateIssueResult = {
  id: string;
  key: string;
  self: string;
};

export function createIssue(
  credential: SyncCredential,
  params: { projectKey: string; issueType: string; summary: string },
): Promise<JiraResponse<CreateIssueResult>> {
  return jiraFetch<CreateIssueResult>(
    credential.siteUrl,
    credential,
    "/rest/api/3/issue",
    {
      method: "POST",
      body: {
        fields: {
          project: { key: params.projectKey },
          issuetype: { name: params.issueType },
          summary: params.summary,
        },
      },
    },
  );
}

/**
 * Update fields on an existing issue (PUT /issue/{key}). `fields` is the raw
 * Jira fields object, e.g. `{ summary }` (plain string) or `{ description }`
 * (ADF document). A successful PUT returns 204 No Content.
 */
export function updateIssueFields(
  credential: SyncCredential,
  issueKey: string,
  fields: Record<string, unknown>,
): Promise<JiraResponse<unknown>> {
  return jiraFetch<unknown>(
    credential.siteUrl,
    credential,
    `/rest/api/3/issue/${encodeURIComponent(issueKey)}`,
    { method: "PUT", body: { fields } },
  );
}

/**
 * Add or remove a single label on an issue (PUT /issue/{key}) using the `update`
 * verb. Unlike `fields`, this mutates just the one label and leaves the rest of
 * the issue's labels untouched, so concurrent label changes don't clobber each
 * other. A successful PUT returns 204 No Content.
 */
export function updateIssueLabel(
  credential: SyncCredential,
  issueKey: string,
  op: "add" | "remove",
  label: string,
): Promise<JiraResponse<unknown>> {
  return jiraFetch<unknown>(
    credential.siteUrl,
    credential,
    `/rest/api/3/issue/${encodeURIComponent(issueKey)}`,
    { method: "PUT", body: { update: { labels: [{ [op]: label }] } } },
  );
}

/**
 * Set (or clear) the assignee on an issue (PUT /issue/{key}/assignee). Pass an
 * accountId to assign, or `null` to unassign. A successful PUT returns 204.
 */
export function assignIssue(
  credential: SyncCredential,
  issueKey: string,
  accountId: string | null,
): Promise<JiraResponse<unknown>> {
  return jiraFetch<unknown>(
    credential.siteUrl,
    credential,
    `/rest/api/3/issue/${encodeURIComponent(issueKey)}/assignee`,
    { method: "PUT", body: { accountId } },
  );
}

/**
 * Add a comment to an issue (POST /issue/{key}/comment). `body` must be an ADF
 * document. A successful POST returns 201 Created.
 */
export function addComment(
  credential: SyncCredential,
  issueKey: string,
  body: Record<string, unknown>,
): Promise<JiraResponse<{ id?: string }>> {
  return jiraFetch<{ id?: string }>(
    credential.siteUrl,
    credential,
    `/rest/api/3/issue/${encodeURIComponent(issueKey)}/comment`,
    { method: "POST", body: { body } },
  );
}

export type JiraAttachmentResult = {
  id: string;
  filename?: string;
  content?: string;
};

/**
 * Upload a file as an issue attachment (POST /issue/{key}/attachments). Unlike
 * the JSON calls, this sends `multipart/form-data` and requires the
 * `X-Atlassian-Token: no-check` header (XSRF guard). The `Content-Type` is left
 * for fetch to set so the multipart boundary is generated correctly. Jira
 * returns an array of the created attachments (we use the first).
 */
export async function addAttachment(
  credential: SyncCredential,
  issueKey: string,
  file: { blob: Blob; filename: string },
  timeoutMs: number,
): Promise<JiraResponse<JiraAttachmentResult[]>> {
  const url = `${credential.siteUrl.replace(/\/+$/, "")}/rest/api/3/issue/${encodeURIComponent(issueKey)}/attachments`;

  const form = new FormData();
  form.append("file", file.blob, file.filename);

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: buildAuthHeader(credential),
      Accept: "application/json",
      // Required by Jira's attachment endpoint to bypass its XSRF check.
      "X-Atlassian-Token": "no-check",
    },
    body: form,
    signal: AbortSignal.timeout(timeoutMs),
  });

  const text = await response.text();
  let data: JiraAttachmentResult[] | null = null;
  if (text) {
    try {
      data = JSON.parse(text) as JiraAttachmentResult[];
    } catch {
      data = null;
    }
  }

  return {
    ok: response.ok,
    status: response.status,
    retryAfterMs: parseRetryAfter(response.headers.get("retry-after")),
    data,
    errorText: response.ok ? null : text.slice(0, 300),
  };
}

/**
 * Delete an attachment from Jira (DELETE /attachment/{id}). A successful delete
 * returns 204 No Content; a 404 means it is already gone. Requires the actor to
 * have permission to delete the attachment (their own, or "Delete All
 * Attachments"); otherwise Jira returns 403.
 */
export function deleteAttachment(
  credential: SyncCredential,
  attachmentId: string,
): Promise<JiraResponse<unknown>> {
  return jiraFetch<unknown>(
    credential.siteUrl,
    credential,
    `/rest/api/3/attachment/${encodeURIComponent(attachmentId)}`,
    { method: "DELETE" },
  );
}

export type JiraProjectSearchResult = {
  values?: Array<{ id?: string; key?: string; name?: string }>;
  isLast?: boolean;
  total?: number;
};

export function searchProjects(
  credential: SyncCredential,
  startAt: number,
  maxResults: number,
): Promise<JiraResponse<JiraProjectSearchResult>> {
  return jiraFetch<JiraProjectSearchResult>(
    credential.siteUrl,
    credential,
    `/rest/api/3/project/search?startAt=${startAt}&maxResults=${maxResults}&orderBy=name`,
    { method: "GET" },
  );
}

export type JiraProjectDetail = {
  issueTypes?: Array<{ id?: string; name?: string; subtask?: boolean }>;
};

export function getProjectDetail(
  credential: SyncCredential,
  projectKey: string,
): Promise<JiraResponse<JiraProjectDetail>> {
  return jiraFetch<JiraProjectDetail>(
    credential.siteUrl,
    credential,
    `/rest/api/3/project/${encodeURIComponent(projectKey)}?expand=issueTypes`,
    { method: "GET" },
  );
}

export type JiraProjectStatuses = Array<{
  statuses?: Array<{ name?: string }>;
}>;

/**
 * List every status defined in a project's workflows (grouped by issue type).
 * Used only on the transition failure path to distinguish "target status does
 * not exist in the project" from "exists but is not reachable from the issue's
 * current status".
 */
export function getProjectStatuses(
  credential: SyncCredential,
  projectKey: string,
): Promise<JiraResponse<JiraProjectStatuses>> {
  return jiraFetch<JiraProjectStatuses>(
    credential.siteUrl,
    credential,
    `/rest/api/3/project/${encodeURIComponent(projectKey)}/statuses`,
    { method: "GET" },
  );
}

export type JiraIssueStatus = {
  fields?: { status?: { name?: string } };
};

/**
 * Fetch just the current status of an issue (GET /issue/{key}?fields=status).
 * Used to detect a no-op transition: Jira has no self-transition, so asking to
 * "move" to the status the issue already has would otherwise look like an
 * invalid transition.
 */
export function getIssue(
  credential: SyncCredential,
  issueKey: string,
): Promise<JiraResponse<JiraIssueStatus>> {
  return jiraFetch<JiraIssueStatus>(
    credential.siteUrl,
    credential,
    `/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=status`,
    { method: "GET" },
  );
}

export function getTransitions(
  credential: SyncCredential,
  issueKey: string,
): Promise<JiraResponse<{ transitions: JiraTransition[] }>> {
  return jiraFetch<{ transitions: JiraTransition[] }>(
    credential.siteUrl,
    credential,
    `/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`,
    { method: "GET" },
  );
}

export function doTransition(
  credential: SyncCredential,
  issueKey: string,
  transitionId: string,
): Promise<JiraResponse<unknown>> {
  return jiraFetch<unknown>(
    credential.siteUrl,
    credential,
    `/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`,
    { method: "POST", body: { transition: { id: transitionId } } },
  );
}

/** Build the human-facing browse URL for an issue key. */
export function browseUrl(siteUrl: string, issueKey: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/browse/${issueKey}`;
}
