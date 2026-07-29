import { createFileRoute } from "@tanstack/react-router";
import {
  ChevronDown,
  ChevronUp,
  Edit2,
  FileText,
  History,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Fragment, useState } from "react";
import { useTranslation } from "react-i18next";
import PageTitle from "@/components/page-title";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { AuditLogEntry } from "@/fetchers/workspace/get-workspace-audit-logs";
import useGetProjects from "@/hooks/queries/project/use-get-projects";
import useWorkspaceAuditLogs from "@/hooks/queries/workspace/use-workspace-audit-logs";
import { useWorkspacePermission } from "@/hooks/use-workspace-permission";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/settings/workspace/audit-logs",
)({
  component: AuditLogsRouteComponent,
});

function AuditLogsRouteComponent() {
  const { t } = useTranslation();
  const { workspace, isAdmin, isOwner } = useWorkspacePermission();
  const workspaceId = workspace?.id;

  // Helper to format camelCase or snake_case attributes to sentence case (e.g. "dueDate" -> "Due date")
  const formatAttributeName = (field: string): string => {
    if (!field) return "";
    const result = field
      .replace(/([A-Z])/g, " $1")
      .replace(/[_-]/g, " ")
      .trim();
    return result.charAt(0).toUpperCase() + result.slice(1).toLowerCase();
  };

  // Helper to format values, especially converting dates to DD/MM/YYYY in the local timezone
  const formatChangeValue = (field: string, value: unknown): string => {
    if (value === null || value === undefined) return "";
    const strVal = String(value);
    const lowerField = field.toLowerCase();

    // 1. Handle Estimated Time (stored as minutes, e.g. 480 -> 8h)
    if (
      lowerField.includes("estimatedtime") ||
      lowerField === "estimatedtime"
    ) {
      const minutes = Number(strVal);
      if (!Number.isNaN(minutes)) {
        if (minutes === 0) return "0m";
        const hours = Math.floor(minutes / 60);
        const mins = minutes % 60;
        const parts = [];
        if (hours > 0) parts.push(`${hours}h`);
        if (mins > 0) parts.push(`${mins}m`);
        return parts.join(" ");
      }
      return strVal;
    }

    // 2. Handle Date fields
    const isDateField =
      lowerField.includes("date") ||
      lowerField.includes("time") ||
      lowerField === "createdat" ||
      lowerField === "updatedat";

    if (
      isDateField &&
      (strVal.includes("T") ||
        (strVal.length > 5 && !Number.isNaN(Date.parse(strVal))))
    ) {
      try {
        const date = new Date(strVal);
        const day = String(date.getDate()).padStart(2, "0");
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const year = date.getFullYear();
        return `${day}/${month}/${year}`;
      } catch {
        return strVal;
      }
    }
    return strVal;
  };

  // Filter & Search states
  const [search, setSearch] = useState("");
  const [projectId, setProjectId] = useState("all");
  const [entityType, setEntityType] = useState("all");
  const [actionCategory, setActionCategory] = useState("all");
  const [page, setPage] = useState(1);
  const limit = 20;

  // Collapsed / expanded details state
  const [expandedLogs, setExpandedLogs] = useState<Record<string, boolean>>({});

  // Fetch Projects in workspace for the dropdown filter
  const { data: projects } = useGetProjects({ workspaceId: workspaceId || "" });

  // Fetch Audit Logs using the hook
  const { data: logsData, isLoading } = useWorkspaceAuditLogs({
    workspaceId: workspaceId || "",
    page,
    limit,
    projectId: projectId === "all" ? undefined : projectId,
    entityType: entityType === "all" ? undefined : entityType,
    action: actionCategory === "all" ? undefined : actionCategory,
    search: search.trim() || undefined,
  });

  const toggleExpand = (id: string) => {
    setExpandedLogs((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  // Helper to generate human-readable English sentences from action types
  const getActionSentence = (log: AuditLogEntry) => {
    const formatNameInQuotes = (name?: string | null) => {
      if (!name) return "";
      if (name.length > 30) {
        return `"${name.substring(0, 30)}..."`;
      }
      return `"${name}"`;
    };

    const target = formatNameInQuotes(log.entityName);

    switch (log.action) {
      // Workspace
      case "workspace.created":
        return `Created workspace ${target}`;
      case "workspace.updated":
        return `Updated workspace settings for ${target}`;
      case "workspace.deleted":
        return `Deleted workspace ${target}`;
      case "workspace.member_invited":
        return `Invited member ${formatNameInQuotes(log.entityName || log.userEmail)}`;
      case "workspace.member_joined":
        return `Member ${formatNameInQuotes(log.userName || log.entityName)} joined the workspace`;
      case "workspace.member_removed":
        return `Removed member ${formatNameInQuotes(log.userName || log.entityName)} from the workspace`;
      case "workspace.member_updated":
        return `Updated role of member ${formatNameInQuotes(log.userName || log.entityName)}`;
      case "workspace.member_invited_cancelled":
        return `Cancelled invitation for ${formatNameInQuotes(log.entityName)}`;

      // Project
      case "project.created":
        return `Created new project ${target}`;
      case "project.updated":
        return `Updated project ${target}`;
      case "project.deleted":
        return `Deleted project ${target}`;
      case "project.archived":
        return `Archived project ${target}`;
      case "project.unarchived":
        return `Unarchived project ${target}`;

      // Column
      case "column.created":
        return `Created status column ${target}`;
      case "column.updated":
        return `Updated status column name to ${target}`;
      case "column.deleted":
        return `Deleted status column ${target}`;
      case "column.reordered":
        return "Reordered status columns";

      // Sprint
      case "sprintCreated":
        return `Created sprint ${target}`;
      case "sprintUpdated":
        return `Updated sprint ${target}`;
      case "sprintDeleted":
        return `Deleted sprint ${target}`;

      // Task
      case "task.created":
        return `Created new task ${target}`;
      case "task.deleted":
        return `Deleted task ${target}`;
      case "task.moved":
        return `Moved task ${target}`;
      case "task.status_changed":
        return `Changed status of task ${target}`;
      case "task.priority_changed":
        return `Changed priority of task ${target}`;
      case "task.unassigned":
        return `Unassigned task ${target}`;
      case "task.assignee_changed":
        return `Changed assignee of task ${target}`;
      case "task.due_date_changed":
        return `Updated due date of task ${target}`;
      case "task.title_changed":
        return `Updated task title to ${target}`;
      case "task.estimated_time_changed":
        return `Changed estimated time of task ${target}`;
      case "task.progress_changed":
        return `Updated progress of task ${target}`;
      case "task.time_logged":
        return `Logged work time for task ${target}`;
      case "task.parent_changed":
        return `Changed parent of task ${target}`;
      case "task.sprint_changed":
        return `Changed sprint of task ${target}`;
      case "task.label_assigned":
        return `Assigned label to task ${target}`;
      case "task.label_unassigned":
        return `Removed label from task ${target}`;
      case "task.label_created":
        return `Created task label ${target}`;
      case "task.label_deleted":
        return `Deleted task label ${target}`;

      // Label
      case "label.created":
        return `Created label ${target}`;
      case "label.updated":
        return `Updated label ${target}`;
      case "label.deleted":
        return `Deleted label ${target}`;

      default:
        return `Performed "${log.action}" on ${log.entityType} ${target}`;
    }
  };

  // Helper to resolve action color variant
  const getActionBadge = (action: string) => {
    const isCreate =
      (action.includes("created") ||
        action.includes("Created") ||
        action.includes("invited")) &&
      !action.includes("cancelled");
    const isDelete =
      action.includes("deleted") ||
      action.includes("Deleted") ||
      action.includes("removed") ||
      action.includes("archived") ||
      action.includes("cancelled");

    if (isCreate) {
      return (
        <Badge
          variant="success"
          size="lg"
          className="flex items-center gap-1 font-normal"
        >
          <Plus className="h-3 w-3" /> Create
        </Badge>
      );
    }
    if (isDelete) {
      return (
        <Badge
          variant="error"
          size="lg"
          className="flex items-center gap-1 font-normal"
        >
          <Trash2 className="h-3 w-3" /> Delete
        </Badge>
      );
    }
    return (
      <Badge
        variant="info"
        size="lg"
        className="flex items-center gap-1 font-normal"
      >
        <Edit2 className="h-3 w-3" /> Update
      </Badge>
    );
  };

  const getEntityLabel = (type: string) => {
    switch (type) {
      case "workspace":
        return "Workspace";
      case "project":
        return "Project";
      case "column":
        return "Column";
      case "sprint":
        return "Sprint";
      case "task":
        return "Task";
      case "member":
        return "Member";
      default:
        return type.charAt(0).toUpperCase() + type.slice(1);
    }
  };

  // Guard access: only admin or owner
  if (!workspaceId) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="text-sm text-muted-foreground animate-pulse">
          Loading workspace...
        </div>
      </div>
    );
  }

  if (!isAdmin && !isOwner) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <Card className="max-w-md w-full border-destructive/20 bg-destructive/5">
          <CardContent className="pt-6 text-center space-y-3">
            <ShieldCheck className="h-10 w-10 text-destructive mx-auto" />
            <h2 className="text-base font-semibold">Access Denied</h2>
            <p className="text-xs text-muted-foreground">
              Audit logs contain sensitive security information and are only
              accessible by Workspace Administrators (Admin) or Owners.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 py-2 pr-6">
      <div className="space-y-1">
        <PageTitle
          title={t("settings:workspaceAuditLogs.title", {
            defaultValue: "Audit Logs",
          })}
        />
        <h1 className="text-2xl font-semibold">Audit Logs</h1>
        <p className="text-sm text-muted-foreground">
          Track configuration changes and activity history in your workspace.
        </p>
      </div>

      <Separator />

      {/* FILTER PANEL */}
      <div className="flex flex-wrap items-center gap-3">
        {/* Search Input */}
        <div className="relative w-64">
          <Search className="absolute top-1/2 -translate-y-1/2 left-3 h-4 w-4 text-muted-foreground/70 pointer-events-none" />
          <Input
            placeholder="Search actor, email, entity..."
            className="pl-9"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1); // Reset page on query change
            }}
          />
        </div>

        {/* Filter by Project */}
        <div className="w-48">
          <Select
            value={projectId}
            onValueChange={(val) => {
              if (val) setProjectId(val);
              setPage(1);
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="All projects">
                {projectId === "all"
                  ? "All projects"
                  : projects?.find((p) => p.id === projectId)?.name ||
                    projectId}
              </SelectValue>
            </SelectTrigger>
            <SelectContent
              alignItemWithTrigger={false}
              className="w-[--anchor-width] max-h-44 overflow-y-auto"
            >
              <SelectItem value="all">All projects</SelectItem>
              {projects?.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Filter by Entity Type */}
        <div className="w-44">
          <Select
            value={entityType}
            onValueChange={(val) => {
              if (val) setEntityType(val);
              setPage(1);
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Entity type">
                {entityType === "all"
                  ? "All entities"
                  : getEntityLabel(entityType)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent
              alignItemWithTrigger={false}
              className="w-[--anchor-width] max-h-44 overflow-y-auto"
            >
              <SelectItem value="all">All entities</SelectItem>
              <SelectItem value="workspace">Workspace</SelectItem>
              <SelectItem value="project">Project</SelectItem>
              <SelectItem value="column">Status Column</SelectItem>
              <SelectItem value="sprint">Sprint</SelectItem>
              <SelectItem value="task">Task</SelectItem>
              <SelectItem value="member">Member</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Filter by Action Category */}
        <div className="w-44">
          <Select
            value={actionCategory}
            onValueChange={(val) => {
              if (val) setActionCategory(val);
              setPage(1);
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Action group">
                {actionCategory === "all"
                  ? "All actions"
                  : actionCategory === "create"
                    ? "Create"
                    : actionCategory === "update"
                      ? "Update"
                      : "Delete / Archive"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent
              alignItemWithTrigger={false}
              className="w-[--anchor-width] max-h-44 overflow-y-auto"
            >
              <SelectItem value="all">All actions</SelectItem>
              <SelectItem value="create">Create</SelectItem>
              <SelectItem value="update">Update</SelectItem>
              <SelectItem value="delete">Delete</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* AUDIT LOG TABLE */}
      <Card className="border border-border/30 bg-background/50">
        {isLoading ? (
          <div className="flex justify-center items-center py-20">
            <div className="flex flex-col items-center gap-3">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
              <p className="text-xs text-muted-foreground">
                Loading activity history...
              </p>
            </div>
          </div>
        ) : !logsData?.data || logsData.data.length === 0 ? (
          <div className="text-center py-16 space-y-3">
            <History className="h-10 w-10 mx-auto text-muted-foreground/40" />
            <h3 className="text-sm font-medium text-foreground/80">
              No audit logs found
            </h3>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto">
              No activity records match the current search filters.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-sidebar/30 hover:bg-sidebar/30">
                  <TableHead className="w-44 text-sm text-center">
                    Time
                  </TableHead>
                  <TableHead className="w-56 text-sm text-center">
                    Actor
                  </TableHead>
                  <TableHead className="w-40 text-sm text-center">
                    Action
                  </TableHead>
                  <TableHead className="text-sm text-center">
                    Description
                  </TableHead>
                  <TableHead className="w-40 text-sm text-center">
                    Changes
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logsData.data.map((log) => {
                  const isExpanded = expandedLogs[log.id];
                  const initials =
                    log.userName
                      ?.split(" ")
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((n) => n[0].toUpperCase())
                      .join("") || "WS";

                  return (
                    <Fragment key={log.id}>
                      <TableRow className="hover:bg-sidebar/10 group transition-colors">
                        {/* Timestamp */}
                        <TableCell className="text-sm text-muted-foreground/80 whitespace-nowrap align-middle text-center py-3">
                          {new Date(log.createdAt).toLocaleString("en-US", {
                            day: "2-digit",
                            month: "2-digit",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                            second: "2-digit",
                          })}
                        </TableCell>

                        {/* Actor (User info) */}
                        <TableCell className="align-middle text-center py-3">
                          <div className="flex items-center justify-center gap-2">
                            <Avatar className="h-7 w-7">
                              <AvatarFallback className="text-xs font-semibold bg-primary/10 text-primary border border-primary/20">
                                {initials}
                              </AvatarFallback>
                            </Avatar>
                            <div className="flex flex-col text-left min-w-0">
                              <span className="text-sm font-medium truncate block">
                                {log.userName}
                              </span>
                              <span className="text-xs text-muted-foreground truncate block">
                                {log.userEmail}
                              </span>
                            </div>
                          </div>
                        </TableCell>

                        {/* Action badge */}
                        <TableCell className="align-middle text-center py-3">
                          <div className="flex justify-center">
                            {getActionBadge(log.action)}
                          </div>
                        </TableCell>

                        {/* Description Sentence */}
                        <TableCell className="align-middle text-center py-3">
                          <div className="flex flex-col items-center gap-1">
                            <p className="text-sm leading-relaxed text-foreground/90 font-medium">
                              {getActionSentence(log)}
                            </p>
                            <div className="flex flex-wrap items-center justify-center gap-1.5">
                              <Badge
                                variant="secondary"
                                size="sm"
                                className="text-[10px] bg-sidebar-accent/50 text-sidebar-foreground border-none"
                              >
                                {getEntityLabel(log.entityType)}
                              </Badge>
                              {log.projectName && (
                                <Badge
                                  variant="outline"
                                  size="sm"
                                  className="text-[10px] border-border/50 text-muted-foreground/80"
                                >
                                  Project: {log.projectName}
                                </Badge>
                              )}
                            </div>
                          </div>
                        </TableCell>

                        {/* Details toggle */}
                        <TableCell className="text-center align-middle py-3">
                          {log.changes && log.changes.length > 0 ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 text-sm gap-1 hover:bg-sidebar-accent/70 mx-auto"
                              onClick={() => toggleExpand(log.id)}
                            >
                              {isExpanded ? "Collapse" : "Details"}
                              {isExpanded ? (
                                <ChevronUp className="h-3 w-3" />
                              ) : (
                                <ChevronDown className="h-3 w-3" />
                              )}
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground/50">
                              -
                            </span>
                          )}
                        </TableCell>
                      </TableRow>

                      {/* EXPANDED CHANGES ROW */}
                      {isExpanded && log.changes && (
                        <TableRow className="bg-sidebar/5 hover:bg-sidebar/5 border-t border-b border-border/10">
                          <TableCell colSpan={5} className="p-4">
                            <div className="space-y-2 rounded-lg border border-border/30 bg-sidebar/20 p-3">
                              <h4 className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                                <FileText className="h-3.5 w-3.5 text-primary" />{" "}
                                Attribute changes details
                              </h4>
                              <Table className="border border-border/20 bg-background/30 rounded-md table-fixed w-full divide-y divide-border/20">
                                <TableHeader>
                                  <TableRow className="bg-sidebar/20 hover:bg-sidebar/20">
                                    <TableHead className="h-8 text-xs text-muted-foreground font-semibold w-[30%]">
                                      Attribute
                                    </TableHead>
                                    <TableHead className="h-8 text-xs text-muted-foreground font-semibold w-[35%]">
                                      Old value
                                    </TableHead>
                                    <TableHead className="h-8 text-xs text-muted-foreground font-semibold w-[35%]">
                                      New value
                                    </TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody className="divide-y divide-border/10">
                                  {log.changes.map((change) => (
                                    <TableRow
                                      key={change.field}
                                      className="hover:bg-transparent"
                                    >
                                      <TableCell className="py-2 text-xs font-medium text-foreground/80 w-[30%] truncate">
                                        {formatAttributeName(change.field)}
                                      </TableCell>
                                      <TableCell className="py-2 text-xs w-[35%] truncate">
                                        {change.oldValue === null ||
                                        change.oldValue === undefined ? (
                                          <span className="text-muted-foreground/40 italic">
                                            empty
                                          </span>
                                        ) : typeof change.oldValue ===
                                          "boolean" ? (
                                          <span className="text-red-500 font-medium">
                                            {change.oldValue ? "True" : "False"}
                                          </span>
                                        ) : (
                                          <span className="text-red-500 font-medium">
                                            {formatChangeValue(
                                              change.field,
                                              change.oldValue,
                                            )}
                                          </span>
                                        )}
                                      </TableCell>
                                      <TableCell className="py-2 text-xs w-[35%] truncate">
                                        {change.newValue === null ||
                                        change.newValue === undefined ? (
                                          <span className="text-muted-foreground/40 italic">
                                            empty
                                          </span>
                                        ) : typeof change.newValue ===
                                          "boolean" ? (
                                          <span className="text-green-500 font-medium">
                                            {change.newValue ? "True" : "False"}
                                          </span>
                                        ) : (
                                          <span className="text-green-600 font-semibold">
                                            {formatChangeValue(
                                              change.field,
                                              change.newValue,
                                            )}
                                          </span>
                                        )}
                                      </TableCell>
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      {/* PAGINATION PANEL */}
      {logsData?.pagination && logsData.pagination.totalPages > 1 && (
        <div className="flex items-center justify-between mt-2 px-1">
          <div className="text-xs text-muted-foreground">
            Showing page {page} of {logsData.pagination.totalPages} (
            {logsData.pagination.total} entries)
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs font-normal"
              disabled={page === 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs font-normal"
              disabled={page >= logsData.pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
