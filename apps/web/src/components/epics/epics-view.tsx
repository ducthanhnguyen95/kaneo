import { useNavigate } from "@tanstack/react-router";
import {
  Bug,
  Check,
  CheckSquare,
  ChevronRight,
  FlaskConical,
  GitPullRequest,
  Plus,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import CircularProgress from "@/components/ui/circular-progress";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import useCreateTask from "@/hooks/mutations/task/use-create-task";
import { useDeleteTask } from "@/hooks/mutations/task/use-delete-task";
import { useGetEpics } from "@/hooks/queries/task/use-get-epics";
import { cn } from "@/lib/cn";
import { getPriorityIcon } from "@/lib/priority";
import { toast } from "@/lib/toast";
import queryClient from "@/query-client";
import useProjectStore from "@/store/project";
import type { TaskType } from "@/types/task";
import TaskTypeBadge from "../task/task-type-badge";

type WorkItemType = "task" | "bug" | "change_request" | "uat_bug";

const WORK_ITEM_TYPES = [
  { value: "task", icon: CheckSquare, color: "text-blue-500" },
  { value: "bug", icon: Bug, color: "text-red-500" },
  { value: "change_request", icon: GitPullRequest, color: "text-amber-500" },
  { value: "uat_bug", icon: FlaskConical, color: "text-orange-500" },
] as const;

type EpicNode = {
  id: string;
  title: string;
  number: number | null;
  status: string;
  priority: string | null;
  type: string;
  parentId: string | null;
  assigneeName: string | null;
  children: EpicNode[];
  progress: { completed: number; total: number };
};

type ColumnMeta = {
  slug: string;
  name: string;
  icon: string | null;
  color: string | null;
  isFinal: boolean;
};

type EpicsViewProps = {
  projectId: string;
  workspaceId: string;
  selectedTaskId?: string;
};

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
  const probe = new Option().style;
  probe.color = value;
  return probe.color !== "";
}

function StatusBadge({ status, meta }: { status: string; meta?: ColumnMeta }) {
  const label = meta?.name ?? status.replace(/-/g, " ");
  const customColor =
    meta?.color && isValidCssColor(meta.color) ? meta.color : null;

  if (customColor) {
    return (
      <span
        className="inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide border"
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
        "inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide border border-transparent",
        colorClass,
      )}
    >
      {label}
    </span>
  );
}

function EpicTableRow({
  node,
  projectId,
  workspaceId,
  projectSlug,
  columnMap,
  depth = 0,
  selectedTaskId,
  onSelectTask,
}: {
  node: EpicNode;
  projectId: string;
  workspaceId: string;
  projectSlug: string;
  columnMap: Map<string, ColumnMeta>;
  depth?: number;
  selectedTaskId?: string;
  onSelectTask: (taskId: string) => void;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(true);
  const [isAdding, setIsAdding] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [addingType, setAddingType] = useState<WorkItemType>("task");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const addInputRef = useRef<HTMLInputElement>(null);
  const isSubmittingRef = useRef(false);
  const createTask = useCreateTask();
  const { mutateAsync: deleteTask } = useDeleteTask();

  const handleDelete = async () => {
    try {
      await deleteTask(node.id);
      queryClient.invalidateQueries({ queryKey: ["epics", projectId] });
      queryClient.invalidateQueries({ queryKey: ["tasks", projectId] });
    } catch {
      toast.error(t("tasks:subtasks.deleteError"));
    }
  };

  useEffect(() => {
    if (isAdding) addInputRef.current?.focus();
  }, [isAdding]);

  const hasChildren = node.children.length > 0;
  const baseChildType =
    node.type === "epic" ? "story" : node.type === "story" ? "task" : "subtask";
  const childType = baseChildType === "task" ? addingType : baseChildType;
  const canSelectType = baseChildType === "task";
  const canAddChild =
    node.type !== "subtask" &&
    node.type !== "bug" &&
    node.type !== "change_request" &&
    node.type !== "uat_bug";
  const selectedTypeConfig =
    WORK_ITEM_TYPES.find((type) => type.value === addingType) ??
    WORK_ITEM_TYPES[0];

  const handleAdd = async () => {
    if (!newTitle.trim() || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    try {
      await createTask.mutateAsync({
        title: newTitle.trim(),
        description: "",
        projectId,
        status: "to-do",
        priority: "no-priority",
        type: childType,
        parentId: node.id,
      });
      queryClient.invalidateQueries({ queryKey: ["epics", projectId] });
      setNewTitle("");
      setIsAdding(false);
      setAddingType("task");
    } catch {
      toast.error(t("tasks:subtasks.createError"));
    } finally {
      isSubmittingRef.current = false;
    }
  };

  return (
    <>
      {/* Main row */}
      <tr
        className={cn(
          "group border-b border-border/60 hover:bg-accent/40 transition-colors cursor-pointer",
          selectedTaskId === node.id && "bg-accent/60",
        )}
        onClick={() => onSelectTask(node.id)}
      >
        {/* Checkbox */}
        <td className="w-8 px-3 py-2">
          <input
            type="checkbox"
            className="rounded border-border accent-primary"
            aria-label="Select row"
            onClick={(e) => e.stopPropagation()}
          />
        </td>

        {/* Expand + Type */}
        <td
          className="w-24 px-1 py-2"
          style={{ paddingLeft: `${depth * 16 + 4}px` }}
        >
          <div className="flex items-center gap-1">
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
            <TaskTypeBadge type={node.type as TaskType} />
          </div>
        </td>

        {/* Key */}
        <td className="w-28 px-2 py-2">
          <span className="text-xs font-mono text-muted-foreground whitespace-nowrap">
            {projectSlug}-{node.number ?? "—"}
          </span>
        </td>

        {/* Summary */}
        <td className="py-2 px-2 min-w-0">
          <div className="flex items-center min-w-0">
            <span className="text-sm text-foreground/90 truncate">
              {node.title}
            </span>
          </div>
        </td>

        {/* Progress */}
        <td className="w-28 px-3 py-2">
          {node.progress.total > 0 ? (
            <div className="flex items-center gap-1.5">
              <CircularProgress
                completed={node.progress.completed}
                total={node.progress.total}
              />
              <span className="text-xs text-muted-foreground tabular-nums">
                {node.progress.completed}/{node.progress.total}
              </span>
            </div>
          ) : (
            <span className="text-xs text-muted-foreground/40">—</span>
          )}
        </td>

        {/* Priority */}
        <td className="w-12 px-3 py-2 text-center">
          <span className="inline-flex items-center justify-center">
            {getPriorityIcon(node.priority ?? "no-priority")}
          </span>
        </td>

        {/* Status */}
        <td className="w-36 px-3 py-2">
          <StatusBadge status={node.status} meta={columnMap.get(node.status)} />
        </td>

        {/* Assignee */}
        <td className="w-32 px-3 py-2">
          {node.assigneeName ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <Avatar className="h-5 w-5 shrink-0">
                <AvatarFallback className="text-[10px] font-medium border border-border/30">
                  {node.assigneeName.charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <span className="text-xs text-foreground/80 truncate">
                {node.assigneeName}
              </span>
            </div>
          ) : (
            <span className="text-xs text-muted-foreground/40">—</span>
          )}
        </td>

        {/* Actions */}
        <td className="w-20 px-2 py-2">
          <div className="flex items-center justify-end gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
            {canAddChild && (
              <Button
                variant="ghost"
                size="xs"
                className="text-muted-foreground h-6 w-6 p-0"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsAdding(true);
                  setExpanded(true);
                }}
                title={`Add ${childType}`}
              >
                <Plus className="size-3" />
              </Button>
            )}
            <Button
              variant="ghost"
              size="xs"
              className="text-muted-foreground hover:text-destructive h-6 w-6 p-0"
              onClick={(e) => {
                e.stopPropagation();
                setConfirmDelete(true);
              }}
              title="Delete"
            >
              <Trash2 className="size-3" />
            </Button>
          </div>
        </td>
      </tr>

      {/* Inline add row */}
      {isAdding && (
        <tr className="border-b border-border/60 bg-accent/20">
          <td colSpan={2} />
          <td colSpan={7} className="px-2 py-1.5">
            <div
              className="flex items-center gap-2"
              style={{ paddingLeft: `${(depth + 1) * 20}px` }}
            >
              {canSelectType && (
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      title={t(`tasks:types.${addingType}`)}
                      className="shrink-0 flex items-center justify-center w-6 h-6 rounded border border-border hover:bg-accent/50 transition-colors"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <selectedTypeConfig.icon
                        className={`w-3 h-3 ${selectedTypeConfig.color}`}
                      />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className="w-48 p-1" align="start">
                    <div className="space-y-1">
                      {WORK_ITEM_TYPES.map((type) => (
                        <button
                          key={type.value}
                          type="button"
                          className="w-full flex items-center gap-2 px-2 py-1.5 text-sm hover:bg-accent/50 text-left transition-colors h-8 rounded"
                          onClick={(e) => {
                            e.stopPropagation();
                            setAddingType(type.value);
                          }}
                        >
                          <type.icon className={`w-3.5 h-3.5 ${type.color}`} />
                          <span className="text-sm">
                            {t(`tasks:types.${type.value}`)}
                          </span>
                          {addingType === type.value && (
                            <Check className="ml-auto h-4 w-4" />
                          )}
                        </button>
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>
              )}
              <input
                ref={addInputRef}
                className="flex-1 text-sm bg-background border border-border rounded px-2 py-1 outline-none focus:ring-1 focus:ring-ring"
                placeholder={t("tasks:epics.typeInputPlaceholder", {
                  type: t(`tasks:epics.types.${childType}`),
                })}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.stopPropagation();
                    handleAdd();
                  }
                  if (e.key === "Escape") {
                    setIsAdding(false);
                    setNewTitle("");
                    setAddingType("task");
                  }
                }}
              />
              <Button
                size="xs"
                onClick={handleAdd}
                disabled={!newTitle.trim() || createTask.isPending}
              >
                {t("tasks:subtasks.addAction")}
              </Button>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => {
                  setIsAdding(false);
                  setNewTitle("");
                  setAddingType("task");
                }}
              >
                {t("common:actions.cancel")}
              </Button>
            </div>
          </td>
        </tr>
      )}

      {/* Children */}
      {expanded &&
        node.children.map((child) => (
          <EpicTableRow
            key={child.id}
            node={child}
            projectId={projectId}
            workspaceId={workspaceId}
            projectSlug={projectSlug}
            columnMap={columnMap}
            depth={depth + 1}
            selectedTaskId={selectedTaskId}
            onSelectTask={onSelectTask}
          />
        ))}

      <AlertDialog
        open={confirmDelete}
        onOpenChange={(open) => !open && setConfirmDelete(false)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("tasks:subtasks.deleteDialogTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("tasks:subtasks.deleteDialogDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose>
              <Button variant="outline" size="sm">
                {t("common:actions.cancel")}
              </Button>
            </AlertDialogClose>
            <AlertDialogClose onClick={handleDelete}>
              <Button variant="destructive" size="sm">
                {t("tasks:subtasks.deleteAction")}
              </Button>
            </AlertDialogClose>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export default function EpicsView({
  projectId,
  workspaceId,
  selectedTaskId,
}: EpicsViewProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data, isLoading } = useGetEpics(projectId);
  const [isCreatingEpic, setIsCreatingEpic] = useState(false);
  const [newEpicTitle, setNewEpicTitle] = useState("");
  const epicInputRef = useRef<HTMLInputElement>(null);
  const isSubmittingRef = useRef(false);
  const createTask = useCreateTask();
  const { project } = useProjectStore();
  const projectSlug = project?.slug ?? "";

  const handleSelectTask = useCallback(
    (taskId: string) => {
      navigate({ to: ".", search: { taskId }, replace: true });
    },
    [navigate],
  );

  useEffect(() => {
    if (isCreatingEpic) {
      epicInputRef.current?.focus();
      epicInputRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [isCreatingEpic]);

  const epicsData = data as
    | { data?: EpicNode[]; columns?: ColumnMeta[] }
    | undefined;
  const epics: EpicNode[] = epicsData?.data ?? [];
  const columnMap = new Map<string, ColumnMeta>(
    (epicsData?.columns ?? []).map((c) => [c.slug, c]),
  );

  const handleCreateEpic = async () => {
    if (!newEpicTitle.trim() || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    try {
      await createTask.mutateAsync({
        title: newEpicTitle.trim(),
        description: "",
        projectId,
        status: "to-do",
        priority: "no-priority",
        type: "epic",
      });
      queryClient.invalidateQueries({ queryKey: ["epics", projectId] });
      setNewEpicTitle("");
      setIsCreatingEpic(false);
    } catch {
      toast.error(t("tasks:subtasks.createError"));
    } finally {
      isSubmittingRef.current = false;
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-32 text-sm text-muted-foreground">
        {t("common:empty.loading")}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden p-4">
      <div className="mb-4 flex shrink-0 items-center justify-between">
        <h2 className="text-sm font-semibold text-foreground">
          {t("tasks:epics.title")}
        </h2>
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5 h-7 text-xs"
          onClick={() => setIsCreatingEpic(true)}
        >
          <Plus className="size-3.5" />
          {t("tasks:epics.createEpic")}
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-border bg-background overscroll-contain">
        <table className="w-full table-fixed border-collapse">
          <colgroup>
            <col className="w-8" />
            <col className="w-24" />
            <col className="w-28" />
            <col />
            <col className="w-28" />
            <col className="w-12" />
            <col className="w-36" />
            <col className="w-32" />
            <col className="w-20" />
          </colgroup>
          <thead className="sticky top-0 z-10 bg-background">
            <tr className="border-b border-border bg-muted/30">
              <th className="px-3 py-2 text-left" aria-label="Select" />
              <th className="px-1 py-2 text-left text-xs font-medium text-muted-foreground">
                Type
              </th>
              <th className="px-2 py-2 text-left text-xs font-medium text-muted-foreground">
                Key
              </th>
              <th className="px-2 py-2 text-left text-xs font-medium text-muted-foreground">
                Summary
              </th>
              <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                {t("tasks:epics.progress")}
              </th>
              <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                Priority
              </th>
              <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                Status
              </th>
              <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                Assignee
              </th>
              <th className="px-2 py-2" aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {isCreatingEpic && (
              <tr className="border-b border-border bg-accent/20">
                <td colSpan={2} />
                <td colSpan={7} className="px-2 py-1.5">
                  <div className="flex items-center gap-2">
                    <input
                      ref={epicInputRef}
                      className="flex-1 text-sm bg-background border border-border rounded px-2 py-1 outline-none focus:ring-1 focus:ring-ring"
                      placeholder={t("tasks:epics.typeInputPlaceholder", {
                        type: t("tasks:epics.types.epic"),
                      })}
                      value={newEpicTitle}
                      onChange={(e) => setNewEpicTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          e.stopPropagation();
                          handleCreateEpic();
                        }
                        if (e.key === "Escape") {
                          setIsCreatingEpic(false);
                          setNewEpicTitle("");
                        }
                      }}
                    />
                    <Button
                      size="xs"
                      onClick={handleCreateEpic}
                      disabled={!newEpicTitle.trim() || createTask.isPending}
                    >
                      {t("tasks:subtasks.addAction")}
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setIsCreatingEpic(false);
                        setNewEpicTitle("");
                      }}
                    >
                      {t("common:actions.cancel")}
                    </Button>
                  </div>
                </td>
              </tr>
            )}

            {epics.length === 0 && !isCreatingEpic && (
              <tr>
                <td
                  colSpan={9}
                  className="py-12 text-center text-sm text-muted-foreground"
                >
                  <div className="flex flex-col items-center gap-3">
                    <p>{t("tasks:epics.empty")}</p>
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5 h-7 text-xs"
                      onClick={() => setIsCreatingEpic(true)}
                    >
                      <Plus className="size-3.5" />
                      {t("tasks:epics.createEpic")}
                    </Button>
                  </div>
                </td>
              </tr>
            )}

            {epics.map((epic) => (
              <EpicTableRow
                key={epic.id}
                node={epic}
                projectId={projectId}
                workspaceId={workspaceId}
                projectSlug={projectSlug}
                columnMap={columnMap}
                depth={0}
                selectedTaskId={selectedTaskId}
                onSelectTask={handleSelectTask}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
