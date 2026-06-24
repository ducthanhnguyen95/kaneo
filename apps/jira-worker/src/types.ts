/**
 * Plain DTOs returned by the Kaneo `/jira/sync` API. The worker no longer owns
 * a database schema; these mirror the JSON shapes the API serves.
 */

/**
 * The Kaneo user who triggered the change, resolved by the API at claim time so
 * the DB-less worker can show a human identity (name + email) in alerts.
 */
export type OutboxActor = {
  id: string;
  name: string;
  email: string;
};

export type OutboxItem = {
  id: string;
  integrationId: string | null;
  taskId: string | null;
  actorUserId: string | null;
  actor: OutboxActor | null;
  operation: string;
  payload: Record<string, unknown>;
  dedupeKey: string | null;
  status: string;
  attempts: number;
  maxAttempts: number;
};

export type SyncCredential = {
  id: string;
  userId: string;
  siteUrl: string;
  jiraEmail: string;
  // Decrypted server-side; `null` when the stored token could not be decrypted.
  apiToken: string | null;
  jiraAccountId: string | null;
  isValid: boolean;
};

export type CredentialValidationResult = {
  isValid: boolean;
  jiraAccountId?: string | null;
  displayName?: string | null;
  lastError?: string | null;
};

export type JiraSyncConfig = {
  siteUrl: string;
  jiraProjectKey: string;
  defaultIssueType: string;
  createIssueOnTaskCreated?: boolean;
  statusMapping?: Record<string, string>;
  syncFields?: { status?: boolean };
};

export type IssueLink = {
  externalId: string;
  url: string;
  title: string | null;
};

/**
 * Resolved server-side context for a project-scoped sync operation: the
 * project's Jira config, the existing issue link (if any), and the actor's
 * decrypted credential (or null when missing → dead-letter).
 */
export type OutboxItemContext = {
  config: JiraSyncConfig | null;
  issueLink: IssueLink | null;
  credential: SyncCredential | null;
};

export type LookupType = "projects" | "issue_types";

/**
 * An interactive lookup claimed from the API's lookup queue. The worker calls
 * Jira on the user's behalf and reports the result back (async pull model).
 */
export type LookupRequest = {
  id: string;
  type: LookupType;
  projectKey: string | null;
  credentialId: string;
};
