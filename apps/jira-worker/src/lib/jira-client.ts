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
