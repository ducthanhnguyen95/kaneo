import { timingSafeEqual } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { workerConfig } from "../config";
import { kaneoApi } from "./api-client";
import { getProjectDetail, searchProjects } from "./jira-client";

/**
 * Interactive Jira lookups (project / issue-type pickers) run through the worker
 * so that — like the sync path — the worker is the ONLY component that reaches
 * Jira (it lives inside the VPN). The Kaneo API calls these endpoints
 * synchronously and forwards the result to the browser; Jira credentials are
 * resolved via the existing `/jira/sync/credentials/:id` API (decrypted
 * server-side), so the worker never holds the encryption key.
 *
 * Auth: the same shared `JIRA_WORKER_SERVICE_TOKEN` used between worker ↔ API,
 * here in the API → worker direction.
 */

type LookupError = { status: number; message: string };

function isLookupError(value: unknown): value is LookupError {
  return (
    typeof value === "object" &&
    value !== null &&
    "status" in value &&
    "message" in value
  );
}

function isAuthorized(req: IncomingMessage): boolean {
  const expected = workerConfig.serviceToken;
  if (!expected) {
    return false;
  }
  const provided =
    req.headers.authorization?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? "";
  if (!provided) {
    return false;
  }
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      // Guard against unbounded bodies.
      if (raw.length > 1_000_000) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw) as Record<string, unknown>);
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

async function resolveCredential(credentialId: string) {
  const credential = await kaneoApi.getCredential(credentialId);
  if (!credential) {
    throw { status: 404, message: "Jira credential not found" } as LookupError;
  }
  if (!credential.apiToken) {
    throw {
      status: 400,
      message: "Stored Jira token could not be read. Reconnect your account.",
    } as LookupError;
  }
  return credential;
}

async function handleListProjects(body: Record<string, unknown>) {
  const credentialId =
    typeof body.credentialId === "string" ? body.credentialId : null;
  if (!credentialId) {
    throw { status: 400, message: "credentialId is required" } as LookupError;
  }

  const credential = await resolveCredential(credentialId);
  const projects: Array<{ id: string; key: string; name: string }> = [];
  const maxResults = 50;
  let startAt = 0;

  // Bound the loop defensively so a misbehaving site can't spin forever.
  for (let page = 0; page < 50; page++) {
    const res = await searchProjects(credential, startAt, maxResults);
    if (!res.ok || !res.data) {
      if (res.status === 401 || res.status === 403) {
        throw {
          status: 400,
          message: "Jira rejected your credentials. Reconnect your account.",
        } as LookupError;
      }
      throw {
        status: 502,
        message: `Jira request failed (HTTP ${res.status})`,
      } as LookupError;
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

async function handleListIssueTypes(body: Record<string, unknown>) {
  const credentialId =
    typeof body.credentialId === "string" ? body.credentialId : null;
  const projectKey =
    typeof body.projectKey === "string" ? body.projectKey : null;
  if (!credentialId || !projectKey) {
    throw {
      status: 400,
      message: "credentialId and projectKey are required",
    } as LookupError;
  }

  const credential = await resolveCredential(credentialId);
  const res = await getProjectDetail(credential, projectKey);
  if (!res.ok || !res.data) {
    if (res.status === 401 || res.status === 403) {
      throw {
        status: 400,
        message: "Jira rejected your credentials. Reconnect your account.",
      } as LookupError;
    }
    throw {
      status: 502,
      message: `Jira request failed (HTTP ${res.status})`,
    } as LookupError;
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

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  const payload = JSON.stringify(data);
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(payload);
}

export function startLookupServer(): Server {
  const server = createServer((req, res) => {
    void (async () => {
      if (req.method !== "POST") {
        sendJson(res, 405, { message: "Method not allowed" });
        return;
      }
      if (!isAuthorized(req)) {
        sendJson(res, 401, { message: "Invalid worker service token" });
        return;
      }

      try {
        const body = await readJsonBody(req);

        if (req.url === "/lookup/projects") {
          sendJson(res, 200, await handleListProjects(body));
          return;
        }
        if (req.url === "/lookup/issue-types") {
          sendJson(res, 200, await handleListIssueTypes(body));
          return;
        }

        sendJson(res, 404, { message: "Not found" });
      } catch (error) {
        if (isLookupError(error)) {
          sendJson(res, error.status, { message: error.message });
          return;
        }
        sendJson(res, 500, {
          message: error instanceof Error ? error.message : "Lookup failed",
        });
      }
    })();
  });

  server.listen(workerConfig.httpPort, () => {
    console.log(
      `[jira-worker] lookup server listening on :${workerConfig.httpPort}`,
    );
  });

  return server;
}

export function stopLookupServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
  });
}
