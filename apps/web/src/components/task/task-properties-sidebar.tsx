import {
  AlertTriangle,
  Calendar,
  CalendarClock,
  CalendarDays,
  CalendarX,
  Copy,
  Eye,
  GitBranch,
  Network,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { KbdSequence } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import labelColors from "@/constants/label-colors";
import { getApiUrl } from "@/fetchers/get-api-url";
import { useFollowTask } from "@/hooks/mutations/task/use-follow-task";
import { useUnfollowTask } from "@/hooks/mutations/task/use-unfollow-task";
import { useUpdateTask } from "@/hooks/mutations/task/use-update-task";
import { useGetColumns } from "@/hooks/queries/column/use-get-columns";
import useGetGiteaIntegration from "@/hooks/queries/gitea-integration/use-get-gitea-integration";
import useGetGithubIntegration from "@/hooks/queries/github-integration/use-get-github-integration";
import useGetLabelsByTask from "@/hooks/queries/label/use-get-labels-by-task";
import useGetProject from "@/hooks/queries/project/use-get-project";
import useGetProjects from "@/hooks/queries/project/use-get-projects";
import { useGetSprints } from "@/hooks/queries/sprint/use-get-sprints";
import useGetTask from "@/hooks/queries/task/use-get-task";
import { useGetActiveWorkspaceUsers } from "@/hooks/queries/workspace-users/use-get-active-workspace-users";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/cn";
import { getColumnIcon } from "@/lib/column";
import { dueDateStatusColors, getDueDateStatus } from "@/lib/due-date-status";
import { formatDateShort } from "@/lib/format";
import { getPriorityLabel, getStatusDisplayLabel } from "@/lib/i18n/domain";
import { getPriorityIcon } from "@/lib/priority";
import { toast } from "@/lib/toast";
import type Task from "@/types/task";
import TaskAssigneeField from "./task-assignee-field";
import TaskDueDatePopover from "./task-due-date-popover";
import TaskLabelsPopover from "./task-labels-popover";
import TaskMovePopover from "./task-move-popover";
import TaskParentPopover from "./task-parent-popover";
import TaskPriorityPopover from "./task-priority-popover";
import TaskReporterField from "./task-reporter-field";
import TaskSprintPopover from "./task-sprint-popover";
import TaskStartDatePopover from "./task-start-date-popover";
import TaskStatusPopover from "./task-status-popover";

function ReporterAvatar({ task }: { task: Task }) {
  return task.reporter ? (
    <Avatar className="h-[16px] w-[16px]">
      <AvatarImage
        src={task.reporter.image ?? ""}
        alt={task.reporter.name || ""}
      />
      <AvatarFallback className="text-[9px] font-medium border border-border/30 shrink-0 h-[16px] w-[16px]">
        {task.reporter.name?.charAt(0).toUpperCase()}
      </AvatarFallback>
    </Avatar>
  ) : (
    <div className="w-[16px] h-[16px] rounded-full bg-muted border border-border flex items-center justify-center shrink-0">
      <span className="text-[8px] font-medium">?</span>
    </div>
  );
}

function slugify(text: string | undefined): string {
  if (!text) return "";
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50);
}

function generateBranchName(
  pattern: string,
  projectSlug: string | undefined,
  taskNumber: number | null | undefined,
  taskTitle: string | undefined,
): string {
  if (!projectSlug || !taskNumber) return "";
  return pattern
    .replace("{slug}", projectSlug.toLowerCase())
    .replace("{number}", taskNumber.toString())
    .replace("{title}", slugify(taskTitle));
}

type TaskPropertiesSidebarProps = {
  taskId: string | undefined;
  projectId: string;
  workspaceId: string;
  className?: string;
  compact?: boolean;
};

export default function TaskPropertiesSidebar({
  taskId,
  projectId,
  workspaceId,
  className,
  compact = false,
}: TaskPropertiesSidebarProps) {
  const { t } = useTranslation();
  const { data: task } = useGetTask(taskId ?? "");
  const { data: session } = authClient.useSession();
  const currentUserId = session?.user?.id;
  const { mutate: follow } = useFollowTask();
  const { mutate: unfollow } = useUnfollowTask();
  const { mutateAsync: updateTaskMutation } = useUpdateTask();

  useEffect(() => {
    return () => {
      if (taskId) {
        fetch(getApiUrl(`/task/${taskId}/flush-notifications`), {
          method: "POST",
          credentials: "include",
        }).catch((err) => {
          console.error("Failed to flush notifications:", err);
        });
      }
    };
  }, [taskId]);

  const followers = task?.followers || [];
  const isFollowing = followers.some((f: any) => f.id === currentUserId);

  const handleFollowToggle = () => {
    if (!taskId) return;
    if (isFollowing) {
      unfollow(taskId);
    } else {
      follow(taskId);
    }
  };
  const { data: project } = useGetProject({ id: projectId, workspaceId });
  const { data: columns = [] } = useGetColumns(projectId);
  const { data: workspaceUsers } = useGetActiveWorkspaceUsers(workspaceId);
  const { data: taskLabels = [] } = useGetLabelsByTask(taskId ?? "");
  const { data: githubIntegration } = useGetGithubIntegration(projectId);
  const { data: giteaIntegration } = useGetGiteaIntegration(projectId);
  const { data: workspaceProjects = [] } = useGetProjects({ workspaceId });
  const { data: sprints = [] } = useGetSprints(projectId);
  const activeSprint = sprints.find((s) => s.id === task?.sprintId);
  const rawSprintName = task?.sprintName || activeSprint?.name;
  const sprintName = rawSprintName
    ? rawSprintName.length > 15
      ? `${rawSprintName.slice(0, 15)}...`
      : rawSprintName
    : t("tasks:sprint.noSprint", { defaultValue: "No sprint" });
  const canMoveTask =
    Boolean(task) && workspaceProjects.some((p) => p.id !== task?.projectId);
  const statusColumn = columns.find(
    (column) => column.slug === task?.status || column.id === task?.status,
  );
  const statusLabel = getStatusDisplayLabel(
    task?.status ?? "",
    statusColumn?.name,
  );
  const statusIsFinal = statusColumn?.isFinal ?? false;

  const projectSlug = project?.slug;
  const taskNumber = task?.number;
  const branchPattern =
    githubIntegration?.branchPattern ||
    giteaIntegration?.branchPattern ||
    "{slug}-{number}";

  const assignee = workspaceUsers?.members?.find(
    (member) => member.userId === task?.userId,
  );

  const handleCopyTaskLink = () => {
    navigator.clipboard.writeText(
      `${window.location.origin}/dashboard/workspace/${workspaceId}/project/${projectId}/task/${taskId}`,
    );
    toast.message(t("tasks:properties.copyTaskLink"));
  };

  const handleCopyTaskBranch = () => {
    const branchName = generateBranchName(
      branchPattern,
      projectSlug,
      taskNumber,
      task?.title,
    );
    navigator.clipboard.writeText(branchName);
    toast.message(t("tasks:properties.copyTaskBranch"));
  };

  return (
    <div className={className}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
        {/* Compact mode: properties + icons in one row */}
        {compact && (
          <div className="flex flex-row-reverse gap-2 w-full border-b border-border">
            <div className="flex px-3 py-2">
              {task && canMoveTask && (
                <TaskMovePopover
                  task={task}
                  workspaceId={workspaceId}
                  triggerClassName="rounded-l-md rounded-r-none border-r-0"
                />
              )}
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className={cn(
                        "border-r-0",
                        isFollowing
                          ? "text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/20"
                          : "text-foreground",
                        canMoveTask
                          ? "rounded-none"
                          : "rounded-l-md rounded-r-none",
                      )}
                      onClick={() => handleFollowToggle()}
                    >
                      <Eye className="size-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {isFollowing ? "Unfollow task" : "Follow task"}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>

              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-foreground border-r-0 rounded-none"
                      onClick={() => handleCopyTaskLink()}
                    >
                      <Copy className="size-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <KbdSequence
                      keys={["Ctrl", "Shift", "C"]}
                      description={t("tasks:properties.copyTaskLink")}
                      separator=""
                    />
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>

              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-foreground rounded-l-none"
                      onClick={() => handleCopyTaskBranch()}
                    >
                      <GitBranch className="size-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <KbdSequence
                      keys={["Ctrl", "Shift", "G"]}
                      description={t("tasks:properties.copyTaskBranch")}
                      separator=""
                    />
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>

            <div className="flex flex-col gap-1 p-2 w-full">
              <div className="flex flex-row flex-wrap gap-1 items-center">
                {task && (
                  <TaskStatusPopover task={task}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="justify-start h-7 px-1.5 gap-1.5"
                    >
                      {getColumnIcon(task.status ?? "", statusIsFinal)}
                      <span className="text-xs font-semibold truncate">
                        {statusLabel}
                      </span>
                    </Button>
                  </TaskStatusPopover>
                )}
                {task && (
                  <TaskPriorityPopover task={task}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="justify-start h-7 px-1.5 gap-1.5"
                    >
                      {getPriorityIcon(task.priority ?? "")}
                      <span className="text-xs font-semibold truncate">
                        {getPriorityLabel(task.priority ?? "")}
                      </span>
                    </Button>
                  </TaskPriorityPopover>
                )}
                {task && (
                  <TaskAssigneeField
                    task={task}
                    workspaceId={workspaceId}
                    showAssignToMe={false}
                    className="flex flex-col gap-0.5"
                  >
                    <Button
                      variant="ghost"
                      size="sm"
                      className="justify-start h-7 px-1.5 gap-1.5"
                    >
                      {task.userId ? (
                        <Avatar className="h-[16px] w-[16px]">
                          <AvatarImage
                            src={assignee?.user?.image ?? ""}
                            alt={assignee?.user?.name || ""}
                          />
                          <AvatarFallback className="text-[9px] font-medium border border-border/30 flex-shrink-0 h-[16px] w-[16px]">
                            {assignee?.user?.name?.charAt(0).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                      ) : (
                        <div
                          className="w-[16px] h-[16px] rounded-full bg-muted border border-border flex items-center justify-center flex-shrink-0"
                          title={t("tasks:popover.assignee.unassigned")}
                        >
                          <span className="text-[8px] font-medium">?</span>
                        </div>
                      )}
                      <span className="text-xs font-semibold truncate max-w-[180px]">
                        {assignee?.user?.name
                          ? `${assignee.user.name} (Assignee)`
                          : task.assigneeName
                            ? `${task.assigneeName} (Assignee)`
                            : t("tasks:popover.assignee.unassigned")}
                      </span>
                    </Button>
                  </TaskAssigneeField>
                )}
                {task && (
                  <TaskReporterField
                    task={task}
                    workspaceId={workspaceId}
                    showReportToMe={false}
                    className="flex flex-col gap-0.5"
                  >
                    <Button
                      variant="ghost"
                      size="sm"
                      className="justify-start h-7 px-1.5 gap-1.5"
                    >
                      <ReporterAvatar task={task} />
                      <span className="text-xs font-semibold truncate max-w-[180px]">
                        {task.reporter
                          ? `${task.reporter.name} (Reporter)`
                          : "No reporter"}
                      </span>
                    </Button>
                  </TaskReporterField>
                )}
              </div>

              <div className="flex flex-row flex-wrap gap-1 items-center">
                {task && (
                  <TaskSprintPopover task={task}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="justify-start h-7 px-1.5 gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-muted-foreground" />
                      <span
                        className={`text-xs font-semibold ${task.sprintId ? "" : "text-muted-foreground"}`}
                      >
                        {sprintName}
                      </span>
                    </Button>
                  </TaskSprintPopover>
                )}
                {task && (
                  <TaskStartDatePopover task={task}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="justify-start h-7 px-1.5 gap-1.5"
                    >
                      <CalendarDays className="w-3.5 h-3.5 text-muted-foreground" />
                      <span
                        className={`text-xs font-semibold ${task.startDate ? "" : "text-muted-foreground"}`}
                      >
                        {task.startDate
                          ? formatDateShort(task.startDate)
                          : t("tasks:properties.startDate")}
                      </span>
                    </Button>
                  </TaskStartDatePopover>
                )}
                {task && (
                  <TaskDueDatePopover task={task}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="justify-start h-7 px-1.5 gap-1.5"
                    >
                      {task.dueDate ? (
                        <>
                          {getDueDateStatus(task.dueDate) === "overdue" && (
                            <CalendarX
                              className={`w-3.5 h-3.5 ${dueDateStatusColors[getDueDateStatus(task.dueDate)]}`}
                            />
                          )}
                          {getDueDateStatus(task.dueDate) === "due-soon" && (
                            <CalendarClock
                              className={`w-3.5 h-3.5 ${dueDateStatusColors[getDueDateStatus(task.dueDate)]}`}
                            />
                          )}
                          {(getDueDateStatus(task.dueDate) === "far-future" ||
                            getDueDateStatus(task.dueDate) ===
                              "no-due-date") && (
                            <Calendar
                              className={`w-3.5 h-3.5 ${dueDateStatusColors[getDueDateStatus(task.dueDate)]}`}
                            />
                          )}
                          <span className="text-xs font-semibold">
                            {formatDateShort(task.dueDate)}
                          </span>
                        </>
                      ) : (
                        <>
                          <Calendar className="w-3.5 h-3.5 text-muted-foreground" />
                          <span className="text-xs font-semibold text-muted-foreground">
                            {t("tasks:properties.noDate")}
                          </span>
                        </>
                      )}
                    </Button>
                  </TaskDueDatePopover>
                )}
              </div>
            </div>
          </div>
        )}

        {!compact && (
          <>
            {/* Mobile: Compact-style layout */}
            <div className="flex flex-row-reverse gap-2 w-full border-b border-border lg:hidden">
              <div className="flex px-3 py-2">
                {task && canMoveTask && (
                  <TaskMovePopover
                    task={task}
                    workspaceId={workspaceId}
                    triggerClassName="rounded-l-md rounded-r-none border-r-0"
                  />
                )}
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className={cn(
                          "border-r-0",
                          isFollowing
                            ? "text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/20"
                            : "text-foreground",
                          canMoveTask
                            ? "rounded-none"
                            : "rounded-l-md rounded-r-none",
                        )}
                        onClick={() => handleFollowToggle()}
                      >
                        <Eye className="size-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      {isFollowing ? "Unfollow task" : "Follow task"}
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>

                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-foreground border-r-0 rounded-none"
                        onClick={() => handleCopyTaskLink()}
                      >
                        <Copy className="size-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      <KbdSequence
                        keys={["Ctrl", "Shift", "C"]}
                        description={t("tasks:properties.copyTaskLink")}
                        separator=""
                      />
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>

                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-foreground rounded-l-none"
                        onClick={() => handleCopyTaskBranch()}
                      >
                        <GitBranch className="size-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      <KbdSequence
                        keys={["Ctrl", "Shift", "G"]}
                        description={t("tasks:properties.copyTaskBranch")}
                        separator=""
                      />
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>

              <div className="flex flex-col gap-1 p-2 w-full">
                <div className="flex flex-row flex-wrap gap-1 items-center">
                  {task && (
                    <TaskStatusPopover task={task}>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="justify-start h-7 px-1.5 gap-1.5"
                      >
                        {getColumnIcon(task.status ?? "", statusIsFinal)}
                        <span className="text-xs font-semibold truncate">
                          {statusLabel}
                        </span>
                      </Button>
                    </TaskStatusPopover>
                  )}
                  {task && (
                    <TaskPriorityPopover task={task}>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="justify-start h-7 px-1.5 gap-1.5"
                      >
                        {getPriorityIcon(task.priority ?? "")}
                        <span className="text-xs font-semibold truncate">
                          {getPriorityLabel(task.priority ?? "")}
                        </span>
                      </Button>
                    </TaskPriorityPopover>
                  )}
                  {task && (
                    <TaskAssigneeField
                      task={task}
                      workspaceId={workspaceId}
                      showAssignToMe={false}
                      className="flex flex-col gap-0.5"
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        className="justify-start h-7 px-1.5 gap-1.5"
                      >
                        {task.userId ? (
                          <Avatar className="h-[16px] w-[16px]">
                            <AvatarImage
                              src={assignee?.user?.image ?? ""}
                              alt={assignee?.user?.name || ""}
                            />
                            <AvatarFallback className="text-[9px] font-medium border border-border/30 shrink-0 h-[16px] w-[16px]">
                              {assignee?.user?.name?.charAt(0).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                        ) : (
                          <div
                            className="w-[16px] h-[16px] rounded-full bg-muted border border-border flex items-center justify-center shrink-0"
                            title={t("tasks:popover.assignee.unassigned")}
                          >
                            <span className="text-[8px] font-medium">?</span>
                          </div>
                        )}
                        <span className="text-xs font-semibold truncate max-w-[180px]">
                          {assignee?.user?.name
                            ? `${assignee.user.name} (Assignee)`
                            : task.assigneeName
                              ? `${task.assigneeName} (Assignee)`
                              : t("tasks:popover.assignee.unassigned")}
                        </span>
                      </Button>
                    </TaskAssigneeField>
                  )}
                  {task && (
                    <TaskReporterField
                      task={task}
                      workspaceId={workspaceId}
                      showReportToMe={false}
                      className="flex flex-col gap-0.5"
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        className="justify-start h-7 px-1.5 gap-1.5"
                      >
                        <ReporterAvatar task={task} />
                        <span className="text-xs font-semibold truncate max-w-[180px]">
                          {task.reporter
                            ? `${task.reporter.name} (Reporter)`
                            : "No reporter"}
                        </span>
                      </Button>
                    </TaskReporterField>
                  )}
                </div>

                <div className="flex flex-row flex-wrap gap-1 items-center">
                  {task && (
                    <TaskSprintPopover task={task}>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="justify-start h-7 px-1.5 gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-muted-foreground" />
                        <span
                          className={`text-xs font-semibold ${task.sprintId ? "" : "text-muted-foreground"}`}
                        >
                          {sprintName}
                        </span>
                      </Button>
                    </TaskSprintPopover>
                  )}
                  {task && (
                    <TaskStartDatePopover task={task}>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="justify-start h-7 px-1.5 gap-1.5"
                      >
                        <CalendarDays className="w-3.5 h-3.5 text-muted-foreground" />
                        <span
                          className={`text-xs font-semibold ${task.startDate ? "" : "text-muted-foreground"}`}
                        >
                          {task.startDate
                            ? formatDateShort(task.startDate)
                            : t("tasks:properties.startDate")}
                        </span>
                      </Button>
                    </TaskStartDatePopover>
                  )}
                  {task && (
                    <TaskDueDatePopover task={task}>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="justify-start h-7 px-1.5 gap-1.5"
                      >
                        {task.dueDate ? (
                          <>
                            {getDueDateStatus(task.dueDate) === "overdue" && (
                              <CalendarX
                                className={`w-3.5 h-3.5 ${dueDateStatusColors[getDueDateStatus(task.dueDate)]}`}
                              />
                            )}
                            {getDueDateStatus(task.dueDate) === "due-soon" && (
                              <CalendarClock
                                className={`w-3.5 h-3.5 ${dueDateStatusColors[getDueDateStatus(task.dueDate)]}`}
                              />
                            )}
                            {(getDueDateStatus(task.dueDate) === "far-future" ||
                              getDueDateStatus(task.dueDate) ===
                                "no-due-date") && (
                              <Calendar
                                className={`w-3.5 h-3.5 ${dueDateStatusColors[getDueDateStatus(task.dueDate)]}`}
                              />
                            )}
                            <span className="text-xs font-semibold">
                              {formatDateShort(task.dueDate)}
                            </span>
                          </>
                        ) : (
                          <>
                            <Calendar className="w-3.5 h-3.5 text-muted-foreground" />
                            <span className="text-xs font-semibold text-muted-foreground">
                              {t("tasks:properties.noDate")}
                            </span>
                          </>
                        )}
                      </Button>
                    </TaskDueDatePopover>
                  )}
                </div>
              </div>
            </div>

            {/* Desktop: Title + stacked properties */}
            <div className="hidden lg:block">
              <div className="flex items-center justify-between px-3 py-2 border-b border-border lg:border-none">
                <p className="text-sm font-medium text-foreground/70 flex-1">
                  {t("tasks:properties.title")}
                </p>
                <div className="flex">
                  {task && canMoveTask && (
                    <TaskMovePopover
                      task={task}
                      workspaceId={workspaceId}
                      triggerClassName="rounded-l-md rounded-r-none border-r-0"
                    />
                  )}
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          className={cn(
                            "border-r-0",
                            isFollowing
                              ? "text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/20"
                              : "text-foreground",
                            canMoveTask
                              ? "rounded-none"
                              : "rounded-l-md rounded-r-none",
                          )}
                          onClick={() => handleFollowToggle()}
                        >
                          <Eye className="size-4" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>
                        {isFollowing ? "Unfollow task" : "Follow task"}
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>

                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-foreground border-r-0 rounded-none"
                          onClick={() => handleCopyTaskLink()}
                        >
                          <Copy className="size-4" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>
                        <KbdSequence
                          keys={["Ctrl", "Shift", "C"]}
                          description={t("tasks:properties.copyTaskLink")}
                          separator=""
                        />
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>

                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-foreground rounded-l-none"
                          onClick={() => handleCopyTaskBranch()}
                        >
                          <GitBranch className="size-4" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>
                        <KbdSequence
                          keys={["Ctrl", "Shift", "G"]}
                          description={t("tasks:properties.copyTaskBranch")}
                          separator=""
                        />
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
              </div>

              <div className="flex flex-col gap-2 px-3 py-3">
                {task && (
                  <TaskStatusPopover task={task}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="justify-start h-7 px-1.5 gap-1.5 w-full"
                    >
                      {getColumnIcon(task.status ?? "", statusIsFinal)}
                      <span className="text-xs font-semibold truncate">
                        {statusLabel}
                      </span>
                    </Button>
                  </TaskStatusPopover>
                )}
                {task && (
                  <TaskPriorityPopover task={task}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="justify-start h-7 px-1.5 gap-1.5 w-full"
                    >
                      {getPriorityIcon(task.priority ?? "")}
                      <span className="text-xs font-semibold truncate">
                        {getPriorityLabel(task.priority ?? "")}
                      </span>
                    </Button>
                  </TaskPriorityPopover>
                )}
                {task && (
                  <TaskAssigneeField
                    task={task}
                    workspaceId={workspaceId}
                    showAssignToMe={false}
                  >
                    <Button
                      variant="ghost"
                      size="sm"
                      className="justify-start h-7 px-1.5 gap-1.5 w-full"
                    >
                      {task.userId ? (
                        <Avatar className="h-[16px] w-[16px]">
                          <AvatarImage
                            src={assignee?.user?.image ?? ""}
                            alt={assignee?.user?.name || ""}
                          />
                          <AvatarFallback className="text-[9px] font-medium border border-border/30 shrink-0 h-[16px] w-[16px]">
                            {assignee?.user?.name?.charAt(0).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                      ) : (
                        <div
                          className="w-[16px] h-[16px] rounded-full bg-muted border border-border flex items-center justify-center shrink-0"
                          title={t("tasks:popover.assignee.unassigned")}
                        >
                          <span className="text-[8px] font-medium">?</span>
                        </div>
                      )}
                      <span className="text-xs font-semibold truncate max-w-[180px]">
                        {assignee?.user?.name
                          ? `${assignee.user.name} (Assignee)`
                          : task.assigneeName
                            ? `${task.assigneeName} (Assignee)`
                            : t("tasks:popover.assignee.unassigned")}
                      </span>
                    </Button>
                  </TaskAssigneeField>
                )}
                {task && (
                  <TaskReporterField task={task} workspaceId={workspaceId}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="justify-start h-7 px-1.5 gap-1.5 w-full"
                    >
                      <ReporterAvatar task={task} />
                      <span className="text-xs font-semibold truncate max-w-[180px]">
                        {task.reporter
                          ? `${task.reporter.name} (Reporter)`
                          : "No reporter"}
                      </span>
                    </Button>
                  </TaskReporterField>
                )}
                {task && (
                  <TaskSprintPopover task={task}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="justify-start h-7 px-1.5 gap-1.5 w-full"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-muted-foreground" />
                      <span
                        className={`text-xs font-semibold ${task.sprintId ? "" : "text-muted-foreground"}`}
                      >
                        {sprintName}
                      </span>
                    </Button>
                  </TaskSprintPopover>
                )}
                {task && (
                  <TaskStartDatePopover task={task}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="justify-start h-7 px-1.5 gap-1.5 w-full"
                    >
                      <CalendarDays className="w-3.5 h-3.5 text-muted-foreground" />
                      <span
                        className={`text-xs font-semibold ${task.startDate ? "" : "text-muted-foreground"}`}
                      >
                        {task.startDate
                          ? formatDateShort(task.startDate)
                          : t("tasks:properties.startDate")}
                      </span>
                    </Button>
                  </TaskStartDatePopover>
                )}
                {task && (
                  <TaskDueDatePopover task={task}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="justify-start h-7 px-1.5 gap-1.5 w-full"
                    >
                      {task.dueDate ? (
                        <>
                          {getDueDateStatus(task.dueDate) === "overdue" && (
                            <CalendarX
                              className={`w-3.5 h-3.5 ${dueDateStatusColors[getDueDateStatus(task.dueDate)]}`}
                            />
                          )}
                          {getDueDateStatus(task.dueDate) === "due-soon" && (
                            <CalendarClock
                              className={`w-3.5 h-3.5 ${dueDateStatusColors[getDueDateStatus(task.dueDate)]}`}
                            />
                          )}
                          {(getDueDateStatus(task.dueDate) === "far-future" ||
                            getDueDateStatus(task.dueDate) ===
                              "no-due-date") && (
                            <Calendar
                              className={`w-3.5 h-3.5 ${dueDateStatusColors[getDueDateStatus(task.dueDate)]}`}
                            />
                          )}
                          <span className="text-xs font-semibold">
                            {formatDateShort(task.dueDate)}
                          </span>
                        </>
                      ) : (
                        <>
                          <Calendar className="w-3.5 h-3.5 text-muted-foreground" />
                          <span className="text-xs font-semibold text-muted-foreground">
                            {t("tasks:properties.noDate")}
                          </span>
                        </>
                      )}
                    </Button>
                  </TaskDueDatePopover>
                )}
              </div>
            </div>
          </>
        )}

        <div className="hidden lg:flex px-3 flex-col gap-3 p-2">
          <div
            className={cn(
              "flex gap-3",
              // Compact is the wide sheet, so Labels and Parent share a row.
              // The desktop sidebar is a narrow column and stays stacked.
              compact ? "flex-row flex-wrap items-start gap-6" : "flex-col",
            )}
          >
            <div
              className={cn(
                compact
                  ? "flex flex-row items-center gap-1.5"
                  : "flex flex-col gap-1",
              )}
            >
              <span className="text-xs font-medium text-foreground/70 px-2">
                {t("tasks:properties.labels")}
              </span>
              <div className="flex flex-wrap items-center gap-1.5 px-2">
                {task &&
                  taskLabels.length > 0 &&
                  taskLabels.map(
                    (label: { id: string; name: string; color: string }) => (
                      <TaskLabelsPopover
                        key={`edit-${label.id}`}
                        task={task}
                        workspaceId={workspaceId}
                        triggerNativeButton={false}
                      >
                        <Badge
                          variant="outline"
                          className="flex items-center gap-1 px-1.5 py-0.5 cursor-pointer hover:bg-accent/50 transition-colors text-[10px]"
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                            style={{
                              backgroundColor:
                                labelColors.find((c) => c.value === label.color)
                                  ?.color || "var(--color-neutral-400)",
                            }}
                          />
                          <span className="truncate max-w-[60px]">
                            {label.name}
                          </span>
                        </Badge>
                      </TaskLabelsPopover>
                    ),
                  )}

                {task && (
                  <TaskLabelsPopover task={task} workspaceId={workspaceId}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-5 w-5 p-0 rounded-full"
                    >
                      <Plus className="h-3 w-3" />
                    </Button>
                  </TaskLabelsPopover>
                )}
              </div>
            </div>
            {task && task.type !== "epic" && (
              <div
                className={cn(
                  "px-2",
                  compact
                    ? "flex flex-row items-center gap-1.5"
                    : "flex flex-col gap-1",
                )}
              >
                <span className="text-xs font-medium text-foreground/70">
                  {t("tasks:properties.parent")}
                </span>
                <div className="flex items-center gap-1.5">
                  <TaskParentPopover task={task} workspaceId={workspaceId}>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-xs font-medium gap-1.5 text-foreground justify-start max-w-[200px] truncate"
                    >
                      <Network className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      {task.parent ? (
                        <>
                          <span className="font-semibold text-foreground/90 shrink-0">
                            {projectSlug}-{task.parent.number}
                          </span>
                          <span className="truncate text-muted-foreground font-normal">
                            {task.parent.title}
                          </span>
                        </>
                      ) : (
                        <span className="text-muted-foreground font-normal">
                          {t("tasks:properties.parentNone", {
                            defaultValue: "Parent (None)",
                          })}
                        </span>
                      )}
                    </Button>
                  </TaskParentPopover>

                  {task.parent && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground hover:bg-accent rounded"
                      onClick={async (e) => {
                        e.stopPropagation();
                        try {
                          await updateTaskMutation({
                            ...task,
                            parentId: null,
                          });
                        } catch (err) {
                          toast.error(
                            err instanceof Error
                              ? err.message
                              : "Failed to clear parent",
                          );
                        }
                      }}
                    >
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>

          {task?.type === "task" && !task?.parentId && (
            <div className="flex items-start gap-2 rounded-md border border-yellow-300 bg-yellow-50 dark:bg-yellow-950/30 dark:border-yellow-700 px-3 py-2 text-xs text-yellow-800 dark:text-yellow-200">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-yellow-600 dark:text-yellow-400" />
              <span>{t("tasks:properties.standaloneWarning")}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
