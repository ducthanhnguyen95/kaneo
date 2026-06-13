/**
 * Plain DTOs returned by the Kaneo `/jira/sync` API. The worker no longer owns
 * a database schema; these mirror the JSON shapes the API serves.
 */

export type OutboxItem = {
  id: string;
  integrationId: string | null;
  taskId: string | null;
  actorUserId: string | null;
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
