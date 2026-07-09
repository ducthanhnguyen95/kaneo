import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useNavigate } from "@tanstack/react-router";
import { format } from "date-fns";
import { Calendar, CalendarClock, CalendarX, ChevronRight } from "lucide-react";
import { type CSSProperties, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import TaskTypeBadge from "@/components/task/task-type-badge";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useDeleteTask } from "@/hooks/mutations/task/use-delete-task";
import useActiveWorkspace from "@/hooks/queries/workspace/use-active-workspace";
import { useGetActiveWorkspaceUsers } from "@/hooks/queries/workspace-users/use-get-active-workspace-users";
import { cn } from "@/lib/cn";
import { dueDateStatusColors, getDueDateStatus } from "@/lib/due-date-status";
import { getPriorityIcon } from "@/lib/priority";
import { toast } from "@/lib/toast";
import queryClient from "@/query-client";
import useBacklogBulkSelectionStore from "@/store/backlog-bulk-selection";
import useProjectStore from "@/store/project";
import { useUserPreferencesStore } from "@/store/user-preferences";
import type Task from "@/types/task";
import TaskCardContextMenuContent from "../kanban-board/task-card-context-menu/task-card-context-menu-content";
import TaskCardLabels from "../kanban-board/task-labels";
import { ContextMenu, ContextMenuTrigger } from "../ui/context-menu";

type BacklogTaskRowProps = {
  task: Task & { children?: any[] };
  depth?: number;
  allTasks?: Task[];
  disableDragDrop?: boolean;
};

// HELPER STATUS BADGE COMPONENT FOR BACKLOG LIST
const STATUS_COLORS: Record<string, string> = {
  "to-do": "bg-muted text-muted-foreground",
  "in-progress":
    "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
  "in-review":
    "bg-yellow-100 text-yellow-700 dark:bg-yellow-950 dark:text-yellow-300",
  done: "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300",
  backlog: "bg-muted text-muted-foreground",
  planned: "bg-muted text-muted-foreground",
  archived: "bg-muted text-muted-foreground",
};

const FINAL_STATUS_COLOR =
  "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300";

function isValidCssColor(value: string): boolean {
  if (typeof window === "undefined") return false;
  const probe = new Option().style;
  probe.color = value;
  return probe.color !== "";
}

type ColumnMeta = {
  slug: string;
  name: string;
  icon: string | null;
  color: string | null;
  isFinal: boolean;
};

function StatusBadge({ status, meta }: { status: string; meta?: ColumnMeta }) {
  const label = meta?.name ?? status.replace(/-/g, " ");
  const customColor =
    meta?.color && isValidCssColor(meta.color) ? meta.color : null;

  if (customColor) {
    return (
      <span
        className="inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide border shrink-0"
        style={{
          color: customColor,
          borderColor: customColor,
          backgroundColor: `color-mix(in srgb, ${customColor} 14%, transparent)`,
        }}
      >
        {label}
      </span>
    );
  }

  const colorClass =
    STATUS_COLORS[status] ??
    (meta?.isFinal ? FINAL_STATUS_COLOR : "bg-muted text-muted-foreground");

  return (
    <span
      className={cn(
        "inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide border border-transparent shrink-0",
        colorClass,
      )}
    >
      {label}
    </span>
  );
}

export default function BacklogTaskRow({
  task,
  depth = 0,
  allTasks = [],
  disableDragDrop = false,
}: BacklogTaskRowProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id, disabled: disableDragDrop });

  const { project } = useProjectStore();
  const { data: workspace } = useActiveWorkspace();
  const {
    showAssignees,
    showPriority,
    showDueDates,
    showLabels,
    showTaskNumbers,
  } = useUserPreferencesStore();
  const [isDeleteTaskModalOpen, setIsDeleteTaskModalOpen] = useState(false);
  const { mutateAsync: deleteTask } = useDeleteTask();
  const { toggleSelection, isSelected, isFocused } =
    useBacklogBulkSelectionStore();
  const isTaskSelected = isSelected(task.id);
  const isTaskFocused = isFocused(task.id);

  const { data: workspaceUsers } = useGetActiveWorkspaceUsers(
    workspace?.id ?? "",
  );

  const assignee = useMemo(() => {
    return workspaceUsers?.members?.find(
      (member) => member.userId === task.userId,
    );
  }, [workspaceUsers, task.userId]);

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition:
      transition || "transform 200ms cubic-bezier(0.25, 0.46, 0.45, 0.94)",
    touchAction: isDragging ? "none" : "auto",
  };

  const [expanded, setExpanded] = useState(true);
  const hasChildren = task.children && task.children.length > 0;

  const columnMap = useMemo(() => {
    if (!project || !project.columns) return new Map<string, ColumnMeta>();
    return new Map<string, ColumnMeta>(
      project.columns.map((c) => [c.slug, c as any]),
    );
  }, [project]);

  const parentTask = useMemo(() => {
    if (!task.parentId || allTasks.length === 0) return null;
    return allTasks.find((t) => t.id === task.parentId) || null;
  }, [task.parentId, allTasks]);

  const showParentTag = useMemo(() => {
    if (!parentTask || depth > 0) return false;

    if (task.type === "story" && parentTask.type === "epic") {
      return true;
    }
    if (
      ["task", "bug", "change_request", "uat_bug", "other"].includes(
        task.type,
      ) &&
      parentTask.type === "story"
    ) {
      return true;
    }
    if (
      task.type === "subtask" &&
      ["task", "bug", "change_request", "uat_bug", "other"].includes(
        parentTask.type,
      )
    ) {
      return true;
    }

    return false;
  }, [task.type, parentTask, depth]);

  const parentTagStyles = useMemo(() => {
    if (!parentTask) return "";
    if (parentTask.type === "epic") {
      return "bg-pink-100/70 text-pink-600 border border-pink-200/50 dark:bg-pink-950/30 dark:text-pink-400 dark:border-pink-900/50";
    }
    if (parentTask.type === "story") {
      return "bg-emerald-100/70 text-emerald-600 border border-emerald-200/50 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-900/50";
    }
    return "bg-sky-100/70 text-sky-600 border border-sky-200/50 dark:bg-sky-950/30 dark:text-sky-400 dark:border-sky-900/50";
  }, [parentTask]);

  const handleClick = (e: React.MouseEvent) => {
    if (!project || !task) return;
    if (e.defaultPrevented) return;

    if (e.metaKey || e.ctrlKey) {
      e.preventDefault();
      toggleSelection(task.id);
      return;
    }

    const currentParams = new URLSearchParams(window.location.search);
    const currentTaskId = currentParams.get("taskId");

    if (currentTaskId === task.id) {
      navigate({
        to: ".",
        search: {},
      });
    } else {
      navigate({
        to: ".",
        search: { taskId: task.id },
      });
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      handleClick(e as unknown as React.MouseEvent);
    }
  };

  const handleDeleteTask = async () => {
    try {
      await deleteTask(task.id);
      queryClient.invalidateQueries({
        queryKey: ["tasks", project?.id],
      });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("tasks:delete.error"),
      );
    } finally {
      toast.success(t("tasks:delete.success"));
    }
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "border-b border-border/50 transition-all duration-200",
        isDragging && "opacity-50",
        isTaskSelected &&
          "bg-accent/60 shadow-sm ring-1 ring-inset ring-ring/30",
        isTaskFocused && "ring-2 ring-inset ring-ring/50",
      )}
    >
      <ContextMenu>
        <ContextMenuTrigger asChild>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: false positive for onClick and onKeyDown */}
          <div
            onClick={handleClick}
            onKeyDown={handleKeyDown}
            className={cn(
              "group relative flex items-center justify-between gap-3 px-4 py-1.5 transition-colors cursor-pointer min-h-9",
              isTaskSelected ? "bg-accent/45" : "hover:bg-accent/60",
            )}
            {...attributes}
            {...listeners}
            style={{ paddingLeft: `${depth * 16 + 16}px` }}
          >
            {/* Left side: Expand indicator + Priority + Type + ID + Title + Labels */}
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <button
                type="button"
                className="shrink-0 text-muted-foreground hover:text-foreground transition-colors"
                style={{ visibility: hasChildren ? "visible" : "hidden" }}
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded((v) => !v);
                }}
                aria-label={expanded ? "Collapse" : "Expand"}
              >
                <ChevronRight
                  className={cn(
                    "size-3.5 transition-transform duration-150",
                    expanded && "rotate-90",
                  )}
                />
              </button>

              {showPriority && (
                <div className="flex-shrink-0 first:[&_svg]:h-4 first:[&_svg]:w-4">
                  {getPriorityIcon(task.priority ?? "")}
                </div>
              )}

              <TaskTypeBadge type={task.type} />

              {showTaskNumbers && (
                <div className="text-xs font-mono text-muted-foreground flex-shrink-0">
                  {project?.slug}-{task.number}
                </div>
              )}

              <span className="text-sm text-foreground truncate font-medium">
                {task.title}
              </span>

              {showLabels && (
                <div className="flex items-center gap-1 flex-wrap">
                  <TaskCardLabels taskId={task.id} />
                </div>
              )}
            </div>

            {/* Right side: Epic tag + Status + Due Date + Assignee */}
            <div className="flex items-center gap-3 flex-shrink-0">
              {showParentTag && parentTask && (
                <span
                  className={cn(
                    "inline-flex items-center rounded px-2 py-0.5 text-[10px] font-semibold shrink-0 border",
                    parentTagStyles,
                  )}
                >
                  {parentTask.title}
                </span>
              )}

              <div className="w-[96px] flex justify-start shrink-0">
                <StatusBadge
                  status={task.status}
                  meta={columnMap.get(task.status)}
                />
              </div>

              {showDueDates && (
                <div className="w-[76px] flex justify-center shrink-0">
                  {task.dueDate ? (
                    <div
                      className={cn(
                        "flex items-center gap-1 text-[10px] px-2 py-0.5 rounded border border-border/80 flex-shrink-0 bg-background/50",
                        dueDateStatusColors[getDueDateStatus(task.dueDate)],
                      )}
                    >
                      {getDueDateStatus(task.dueDate) === "overdue" && (
                        <CalendarX className="w-3 h-3" />
                      )}
                      {getDueDateStatus(task.dueDate) === "due-soon" && (
                        <CalendarClock className="w-3 h-3" />
                      )}
                      {(getDueDateStatus(task.dueDate) === "far-future" ||
                        getDueDateStatus(task.dueDate) === "no-due-date") && (
                        <Calendar className="w-3 h-3" />
                      )}
                      <span>{format(new Date(task.dueDate), "MMM d")}</span>
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground/50">-</span>
                  )}
                </div>
              )}

              {showAssignees && (
                <div className="flex-shrink-0">
                  {task.userId ? (
                    <Avatar className="h-6 w-6">
                      <AvatarImage
                        src={assignee?.user?.image ?? ""}
                        alt={assignee?.user?.name || ""}
                      />
                      <AvatarFallback className="text-xs font-medium border border-border/30">
                        {assignee?.user?.name?.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                  ) : (
                    <div
                      className="w-6 h-6 rounded-full bg-muted border border-border flex items-center justify-center"
                      title={t("tasks:assignee.unassigned")}
                    >
                      <span className="text-[10px] font-medium text-muted-foreground">
                        ?
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </ContextMenuTrigger>

        {project && workspace && (
          <TaskCardContextMenuContent
            task={task}
            taskCardContext={{
              projectId: project.id,
              worskpaceId: workspace.id,
            }}
            onDeleteClick={() => setIsDeleteTaskModalOpen(true)}
          />
        )}
      </ContextMenu>

      <AlertDialog
        open={isDeleteTaskModalOpen}
        onOpenChange={setIsDeleteTaskModalOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("tasks:delete.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("tasks:delete.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose>
              <Button variant="outline" size="sm">
                {t("common:actions.cancel")}
              </Button>
            </AlertDialogClose>
            <AlertDialogClose onClick={handleDeleteTask}>
              <Button variant="destructive" size="sm">
                {t("tasks:delete.action")}
              </Button>
            </AlertDialogClose>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Children elements recursively rendered */}
      {expanded && hasChildren && (
        <div className="flex flex-col">
          {task.children?.map((child) => (
            <BacklogTaskRow
              key={child.id}
              task={child}
              depth={depth + 1}
              allTasks={allTasks}
              disableDragDrop={disableDragDrop}
            />
          ))}
        </div>
      )}
    </div>
  );
}
