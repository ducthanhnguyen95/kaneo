import { getApiUrl } from "./get-api-url";

export type MonitoringStatus =
  | "not_due"
  | "missing"
  | "under_logged"
  | "complete"
  | "over_logged"
  | "non_working_day";

export type MonitoringPolicy = {
  id: string;
  name: string;
  timezone: string;
  workingDays: number[];
  requiredMinutesPerDay: number;
  allowedVarianceMinutes: number;
  overLoggedThresholdMinutes: number;
  maxEntryMinutes: number;
  submissionDeadlineTime: string;
  submissionGraceDays: number;
  selfViewEnabled: boolean;
  isEnabled: boolean;
  effectiveFrom: string;
  effectiveTo: string | null;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(getApiUrl(`time-log-monitoring/${path}`), {
    credentials: "include",
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      message?: string;
    } | null;
    throw new Error(body?.message ?? "Time-log monitoring request failed");
  }
  return response.json() as Promise<T>;
}

export type MonitoringOverview = {
  configured: boolean;
  from: string | null;
  to: string | null;
  policy?: MonitoringPolicy;
  totals: Partial<Record<MonitoringStatus, number>>;
  members: Array<{
    userId: string;
    userName: string;
    userEmail: string;
    expectedMinutes: number;
    loggedMinutes: number;
    gapMinutes: number;
    missingDays: number;
    underLoggedDays: number;
    completeDays: number;
    anomalyDays: number;
  }>;
  ignoredMembers?: MonitoringIgnore[];
};

export function getMonitoringOverview(
  workspaceId: string,
  filters: {
    period: string;
    from?: string;
    to?: string;
    status?: string;
    search?: string;
    teamId?: string;
  },
) {
  const params = new URLSearchParams({ period: filters.period });
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.status) params.set("status", filters.status);
  if (filters.search) params.set("search", filters.search);
  if (filters.teamId) params.set("teamId", filters.teamId);
  return request<MonitoringOverview>(
    `workspaces/${workspaceId}/overview?${params}`,
  );
}

export function getMemberMonitoring(
  workspaceId: string,
  userId: string,
  period: string,
  from?: string,
  to?: string,
) {
  const params = new URLSearchParams({ period });
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  return request<{
    configured: boolean;
    member?: { userId: string; name: string; email: string };
    days: Array<{
      id: string;
      localDate: string;
      expectedMinutes: number;
      loggedMinutes: number;
      gapMinutes: number;
      entriesCount: number;
      status: MonitoringStatus;
      flags: string[];
      entries: Array<{
        id: string;
        duration: number | null;
        startTime: string;
        description: string | null;
        taskId: string;
        taskTitle: string;
        taskNumber: number | null;
        projectId: string;
        projectName: string;
        projectSlug: string;
      }>;
    }>;
  }>(`workspaces/${workspaceId}/members/${userId}?${params.toString()}`);
}

export function getMyMonitoring(
  workspaceId: string,
  period: string,
  from?: string,
  to?: string,
) {
  const params = new URLSearchParams({ period });
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  return request<{
    configured: boolean;
    days: Array<{
      id: string;
      localDate: string;
      expectedMinutes: number;
      loggedMinutes: number;
      gapMinutes: number;
      status: MonitoringStatus;
      flags: string[];
    }>;
  }>(`workspaces/${workspaceId}/me?${params.toString()}`);
}

export function getMonitoringPolicy(workspaceId: string) {
  return request<{
    current: MonitoringPolicy | null;
    upcoming: MonitoringPolicy | null;
    versions: MonitoringPolicy[];
  }>(`workspaces/${workspaceId}/policy`);
}

export function saveMonitoringPolicy(
  workspaceId: string,
  policy: Omit<MonitoringPolicy, "id">,
  policyId?: string,
) {
  return request<MonitoringPolicy>(`workspaces/${workspaceId}/policy`, {
    method: "PUT",
    body: JSON.stringify({ ...policy, id: policyId }),
  });
}

export type MonitoringIgnore = {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  reason: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  createdAt: string;
};

export function getMonitoringIgnores(workspaceId: string) {
  return request<MonitoringIgnore[]>(`workspaces/${workspaceId}/ignore-list`);
}

export function createMonitoringIgnore(
  workspaceId: string,
  input: {
    userId: string;
    reason?: string;
    effectiveFrom: string;
    effectiveTo?: string;
  },
) {
  return request<MonitoringIgnore>(`workspaces/${workspaceId}/ignore-list`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function endMonitoringIgnore(
  workspaceId: string,
  ignoreId: string,
  effectiveTo: string,
) {
  return request<MonitoringIgnore>(
    `workspaces/${workspaceId}/ignore-list/${ignoreId}`,
    {
      method: "PATCH",
      body: JSON.stringify({ effectiveTo }),
    },
  );
}

export function removeMonitoringIgnore(workspaceId: string, ignoreId: string) {
  return request<MonitoringIgnore>(
    `workspaces/${workspaceId}/ignore-list/${ignoreId}`,
    { method: "DELETE" },
  );
}

export function recomputeMonitoring(
  workspaceId: string,
  fromDate: string,
  toDate: string,
) {
  return request<{ id: string; status: string }>(
    `workspaces/${workspaceId}/recompute`,
    {
      method: "POST",
      body: JSON.stringify({ fromDate, toDate }),
    },
  );
}
