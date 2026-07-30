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
  // Resolved server-side (from the task) so alerts can build a valid Kaneo deep
  // link. `null` when the task/project has been deleted.
  projectId: string | null;
  workspaceId: string | null;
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
  // Keys may be canonical workflow status names or legacy Kaneo column slugs.
  // The transition resolver supports both during the migration window.
  statusMapping?: Record<string, string>;
  priorityMapping?: Record<string, string>;
  // Jira custom field id used to store the start date (e.g. "customfield_10015").
  // When absent, start date updates are soft-skipped.
  startDateFieldId?: string;
  syncFields?: {
    status?: boolean;
    assignee?: boolean;
    title?: boolean;
    description?: boolean;
    priority?: boolean;
    comment?: boolean;
    dueDate?: boolean;
    startDate?: boolean;
    estimate?: boolean;
    attachment?: boolean;
  };
};

export type IssueLink = {
  externalId: string;
  url: string;
  title: string | null;
};

/**
 * Resolved attachment metadata for an `attachment` operation. `alreadySynced`
 * is true when the asset already has a recorded Jira attachment link, letting
 * the worker skip a duplicate upload on retry.
 */
export type AttachmentContext = {
  assetId: string;
  filename: string;
  mimeType: string;
  alreadySynced: boolean;
};

/**
 * Resolved context for an `attachment_delete` operation. `jiraAttachmentId` is
 * the recorded Jira attachment to delete, or null when no link exists (asset
 * never synced or already deleted) — the worker then treats the op as a no-op.
 */
export type AttachmentDeleteContext = {
  assetId: string;
  jiraAttachmentId: string | null;
};

/**
 * Resolved server-side context for a project-scoped sync operation: the
 * project's Jira config, the existing issue link (if any), the actor's
 * decrypted credential (or null when missing → dead-letter), and attachment
 * metadata (only for `attachment` operations).
 */
export type OutboxItemContext = {
  config: JiraSyncConfig | null;
  issueLink: IssueLink | null;
  credential: SyncCredential | null;
  attachment: AttachmentContext | null;
  attachmentDelete: AttachmentDeleteContext | null;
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
