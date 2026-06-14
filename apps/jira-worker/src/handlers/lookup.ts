import { kaneoApi } from "../lib/api-client";
import { getProjectDetail, searchProjects } from "../lib/jira-client";
import type { LookupRequest, SyncCredential } from "../types";

/**
 * Interactive Jira lookups (project / issue-type pickers) follow the same async
 * pull model as the sync outbox: the API enqueues a lookup, the worker (the only
 * component that reaches Jira) claims it here, calls Jira on the user's behalf,
 * and reports the result back. The browser polls the API for the result.
 */

class LookupFailure extends Error {}

async function resolveCredential(
  credentialId: string,
): Promise<SyncCredential> {
  const credential = await kaneoApi.getCredential(credentialId);
  if (!credential) {
    throw new LookupFailure("Jira credential not found");
  }
  if (!credential.apiToken) {
    throw new LookupFailure(
      "Stored Jira token could not be read. Reconnect your account.",
    );
  }
  return credential;
}

async function listProjects(
  credential: SyncCredential,
): Promise<Array<{ id: string; key: string; name: string }>> {
  const projects: Array<{ id: string; key: string; name: string }> = [];
  const maxResults = 50;
  let startAt = 0;

  // Bound the loop defensively so a misbehaving site can't spin forever.
  for (let page = 0; page < 50; page++) {
    const res = await searchProjects(credential, startAt, maxResults);
    if (!res.ok || !res.data) {
      if (res.status === 401 || res.status === 403) {
        throw new LookupFailure(
          "Jira rejected your credentials. Reconnect your account.",
        );
      }
      throw new LookupFailure(`Jira request failed (HTTP ${res.status})`);
    }

    const values = res.data.values ?? [];
    for (const p of values) {
      if (p.key && p.name) {
        projects.push({ id: p.id ?? p.key, key: p.key, name: p.name });
      }
    }

    if (res.data.isLast || values.length < maxResults) {
      break;
    }
    startAt += maxResults;
  }

  return projects;
}

async function listIssueTypes(
  credential: SyncCredential,
  projectKey: string,
): Promise<Array<{ id: string; name: string; subtask: boolean }>> {
  const res = await getProjectDetail(credential, projectKey);
  if (!res.ok || !res.data) {
    if (res.status === 401 || res.status === 403) {
      throw new LookupFailure(
        "Jira rejected your credentials. Reconnect your account.",
      );
    }
    throw new LookupFailure(`Jira request failed (HTTP ${res.status})`);
  }

  return (res.data.issueTypes ?? [])
    .filter((type): type is { id: string; name: string; subtask?: boolean } =>
      Boolean(type.id && type.name),
    )
    .map((type) => ({
      id: type.id,
      name: type.name,
      subtask: Boolean(type.subtask),
    }));
}

/**
 * Process a single claimed lookup and report the outcome to the API. Never
 * throws: failures are reported as a failed lookup so the browser stops polling.
 */
export async function processLookup(lookup: LookupRequest): Promise<void> {
  try {
    const credential = await resolveCredential(lookup.credentialId);

    let result: unknown;
    if (lookup.type === "projects") {
      result = await listProjects(credential);
    } else if (lookup.type === "issue_types") {
      if (!lookup.projectKey) {
        throw new LookupFailure(
          "projectKey is required for issue_types lookup",
        );
      }
      result = await listIssueTypes(credential, lookup.projectKey);
    } else {
      throw new LookupFailure(`Unknown lookup type "${lookup.type}"`);
    }

    await kaneoApi.completeLookup(lookup.id, result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Jira lookup failed";
    await kaneoApi.failLookup(lookup.id, message);
  }
}
