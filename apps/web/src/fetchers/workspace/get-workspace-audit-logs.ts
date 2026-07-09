import { getApiUrl } from "@/fetchers/get-api-url";

export type AuditLogEntry = {
  id: string;
  workspaceId: string | null;
  workspaceName: string | null;
  projectId: string | null;
  projectName: string | null;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  action: string;
  entityType: string;
  entityId: string;
  entityName: string | null;
  changes: Array<{
    field: string;
    oldValue: unknown;
    newValue: unknown;
  }> | null;
  snapshot: unknown | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
};

export type AuditLogsResponse = {
  data: AuditLogEntry[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
};

export type GetAuditLogsParams = {
  workspaceId: string;
  page?: number;
  limit?: number;
  projectId?: string;
  entityType?: string;
  action?: string;
  userId?: string;
  search?: string;
};

async function getWorkspaceAuditLogs({
  workspaceId,
  page,
  limit,
  projectId,
  entityType,
  action,
  userId,
  search,
}: GetAuditLogsParams): Promise<AuditLogsResponse> {
  const queryParams = new URLSearchParams();
  if (page) queryParams.append("page", String(page));
  if (limit) queryParams.append("limit", String(limit));
  if (projectId && projectId !== "all")
    queryParams.append("projectId", projectId);
  if (entityType && entityType !== "all")
    queryParams.append("entityType", entityType);
  if (action && action !== "all") queryParams.append("action", action);
  if (userId) queryParams.append("userId", userId);
  if (search) queryParams.append("search", search);

  const queryString = queryParams.toString();
  const url = getApiUrl(
    `/workspaces/${workspaceId}/audit-logs${queryString ? `?${queryString}` : ""}`,
  );

  const response = await fetch(url, {
    credentials: "include",
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error || "Failed to fetch audit logs");
  }

  return (await response.json()) as AuditLogsResponse;
}

export default getWorkspaceAuditLogs;
