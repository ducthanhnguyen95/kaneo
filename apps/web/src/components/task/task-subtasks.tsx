import { useNavigate } from "@tanstack/react-router";
import { AnimatePresence } from "framer-motion";
import {
  Bug,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  FlaskConical,
  GitPullRequest,
  Plus,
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
import { Button } from "@/components/ui/button";
import CircularProgress from "@/components/ui/circular-progress";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import useCreateTask from "@/hooks/mutations/task/use-create-task";
import { useDeleteTask } from "@/hooks/mutations/task/use-delete-task";
import { useGetTaskChildren } from "@/hooks/queries/task/use-get-task-children";
import useActiveWorkspace from "@/hooks/queries/workspace/use-active-workspace";
import { useGetActiveWorkspaceUsers } from "@/hooks/queries/workspace-users/use-get-active-workspace-users";
import { toast } from "@/lib/toast";
import queryClient from "@/query-client";
import type Task from "@/types/task";
import SubtaskRow from "./subtask-row";

type WorkItemType = "task" | "bug" | "change_request" | "uat_bug";

const WORK_ITEM_TYPES = [
  { value: "task", icon: CheckSquare, color: "text-blue-500" },
  { value: "bug", icon: Bug, color: "text-red-500" },
  { value: "change_request", icon: GitPullRequest, color: "text-amber-500" },
  { value: "uat_bug", icon: FlaskConical, color: "text-orange-500" },
] as const;

type TaskSubtasksProps = {
  taskId: string;
  projectId: string;
  workspaceId: string;
  taskType?: string;
};

export default function TaskSubtasks({
  taskId,
  projectId,
  workspaceId,
  taskType = "task",
}: TaskSubtasksProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(true);
  const [isAdding, setIsAdding] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [addingType, setAddingType] = useState<WorkItemType>("task");
  const [deleteTaskId, setDeleteTaskId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const isSubmittingRef = useRef(false);

  const childTypesParam =
    taskType === "epic"
      ? "story"
      : taskType === "story"
        ? "task,bug,change_request,uat_bug"
        : "subtask";

  const { data: children = [], isLoading } = useGetTaskChildren(
    projectId,
    taskId,
    childTypesParam,
  );
  const { data: workspace } = useActiveWorkspace();
  const { data: workspaceUsers } = useGetActiveWorkspaceUsers(
    workspace?.id ?? "",
  );
  const createTask = useCreateTask();
  const { mutateAsync: deleteTask } = useDeleteTask();

  const completedCount = children.filter((t) => t.status === "done").length;
  const totalCount = children.length;
  const hasSelection = selectedIds.size > 0;

  // Label depends on parent type
  const childTypeName =
    taskType === "epic"
      ? t("tasks:epics.types.story")
      : taskType === "story"
        ? t("tasks:epics.types.task")
        : t("tasks:subtasks.title");

  const baseChildType: "story" | "task" | "subtask" =
    taskType === "epic" ? "story" : taskType === "story" ? "task" : "subtask";
  const childType: "story" | "subtask" | WorkItemType =
    baseChildType === "task" ? addingType : baseChildType;
  const canSelectType = baseChildType === "task";
  const selectedTypeConfig =
    WORK_ITEM_TYPES.find((type) => type.value === addingType) ??
    WORK_ITEM_TYPES[0];

  const toggleSelection = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
    setFocusedIndex(-1);
  }, []);

  const buildTaskObject = (task: Task): Task => ({
    ...task,
    description: task.description ?? null,
    assigneeId: task.userId,
    assigneeName: task.assigneeName ?? null,
  });

  const getTargetTasks = (currentTask: Task): Task[] => {
    if (hasSelection && selectedIds.has(currentTask.id)) {
      return children.filter((c) => selectedIds.has(c.id)).map(buildTaskObject);
    }
    return [currentTask];
  };

  const getAssignee = (userId: string | null) => {
    if (!userId || !workspaceUsers?.members) return null;
    return workspaceUsers.members.find((m) => m.userId === userId) ?? null;
  };

  const getSelectionRadius = (index: number, isSelected: boolean) => {
    if (!isSelected) return "rounded-md";
    const prevSelected = index > 0 && selectedIds.has(children[index - 1].id);
    const nextSelected =
      index < children.length - 1 && selectedIds.has(children[index + 1].id);
    if (prevSelected && nextSelected) return "rounded-none";
    if (prevSelected) return "rounded-t-none rounded-b-md";
    if (nextSelected) return "rounded-t-md rounded-b-none";
    return "rounded-md";
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container || totalCount === 0) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          "input, textarea, [contenteditable='true'], .ProseMirror",
        )
      )
        return;
      if (!container.contains(document.activeElement) && focusedIndex === -1)
        return;

      switch (e.key) {
        case "ArrowDown":
        case "j":
          e.preventDefault();
          setFocusedIndex((prev) => (prev < totalCount - 1 ? prev + 1 : prev));
          break;
        case "ArrowUp":
        case "k":
          e.preventDefault();
          setFocusedIndex((prev) => (prev > 0 ? prev - 1 : prev));
          break;
        case " ":
          if (focusedIndex >= 0 && focusedIndex < totalCount) {
            e.preventDefault();
            toggleSelection(children[focusedIndex].id);
          }
          break;
        case "Enter":
          if (focusedIndex >= 0 && focusedIndex < totalCount) {
            e.preventDefault();
            navigate({
              to: "/dashboard/workspace/$workspaceId/project/$projectId/task/$taskId",
              params: {
                workspaceId,
                projectId,
                taskId: children[focusedIndex].id,
              },
            });
          }
          break;
        case "Escape":
          if (hasSelection) {
            e.preventDefault();
            clearSelection();
          } else if (focusedIndex >= 0) {
            e.preventDefault();
            setFocusedIndex(-1);
          }
          break;
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    focusedIndex,
    totalCount,
    children,
    hasSelection,
    clearSelection,
    navigate,
    workspaceId,
    projectId,
    toggleSelection,
  ]);

  const handleAddChild = async () => {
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
        parentId: taskId,
      });

      queryClient.invalidateQueries({
        queryKey: ["task-children", projectId, taskId, childTypesParam],
      });
      queryClient.invalidateQueries({
        queryKey: ["epics", projectId],
      });
      setNewTitle("");
      setIsAdding(false);
      setAddingType("task");
    } catch {
      toast.error(t("tasks:subtasks.createError"));
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleDeleteTask = async () => {
    if (!deleteTaskId) return;
    try {
      await deleteTask(deleteTaskId);
      queryClient.invalidateQueries({
        queryKey: ["task-children", projectId, taskId, childTypesParam],
      });
      queryClient.invalidateQueries({
        queryKey: ["epics", projectId],
      });
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(deleteTaskId);
        return next;
      });
      toast.success(t("tasks:subtasks.deleteSuccess"));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("tasks:subtasks.deleteError"),
      );
    } finally {
      setDeleteTaskId(null);
    }
  };

  if (isLoading) return null;

  return (
    <>
      <Collapsible open={isOpen} onOpenChange={setIsOpen} className="w-full">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                {isOpen ? (
                  <ChevronDown className="size-4" />
                ) : (
                  <ChevronRight className="size-4" />
                )}
                <span>{childTypeName}</span>
              </button>
            </CollapsibleTrigger>
            {totalCount > 0 && (
              <span className="flex items-center gap-1.5 ml-0.5">
                <CircularProgress
                  completed={completedCount}
                  total={totalCount}
                />
                <span className="text-xs text-muted-foreground">
                  {completedCount}/{totalCount}
                </span>
              </span>
            )}
          </div>
          <Button
            variant="ghost"
            size="xs"
            className="text-muted-foreground"
            onClick={() => setIsAdding(true)}
          >
            <Plus className="size-3.5" />
          </Button>
        </div>

        <CollapsibleContent>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: keyboard nav managed via document listener */}
          <div
            ref={containerRef}
            className="flex flex-col mt-1"
            onMouseDown={() => {
              if (focusedIndex === -1 && !hasSelection) setFocusedIndex(0);
            }}
          >
            <AnimatePresence initial={false}>
              {children.map((child, index) => {
                const taskObj = buildTaskObject(child);
                const isSelected = selectedIds.has(child.id);

                return (
                  <SubtaskRow
                    key={child.id}
                    task={taskObj}
                    tasks={getTargetTasks(taskObj)}
                    projectId={projectId}
                    workspaceId={workspace?.id ?? workspaceId}
                    isSelected={isSelected}
                    isFocused={focusedIndex === index}
                    selectionRadius={getSelectionRadius(index, isSelected)}
                    assignee={getAssignee(child.userId)}
                    onToggleSelection={() => toggleSelection(child.id)}
                    onNavigate={() =>
                      navigate({
                        to: "/dashboard/workspace/$workspaceId/project/$projectId/task/$taskId",
                        params: { workspaceId, projectId, taskId: child.id },
                      })
                    }
                    onDeleteClick={() => setDeleteTaskId(child.id)}
                  />
                );
              })}
            </AnimatePresence>
          </div>

          {isAdding && (
            <div className="flex items-center gap-2 mt-2">
              {canSelectType && (
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      title={t(`tasks:types.${addingType}`)}
                      className="shrink-0 flex items-center justify-center w-6 h-6 rounded border border-border hover:bg-accent/50 transition-colors"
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
                          onClick={() => setAddingType(type.value)}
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
              <Input
                size="sm"
                placeholder={t("tasks:subtasks.inputPlaceholder")}
                value={newTitle}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setNewTitle(e.target.value)
                }
                onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.stopPropagation();
                    handleAddChild();
                  }
                  if (e.key === "Escape") {
                    setIsAdding(false);
                    setNewTitle("");
                    setAddingType("task");
                  }
                }}
                autoFocus
              />
              <Button
                size="xs"
                onClick={handleAddChild}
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
          )}

          {!isAdding && totalCount === 0 && (
            <p className="text-xs text-muted-foreground px-2 py-1">
              {t("tasks:subtasks.empty")}
            </p>
          )}
        </CollapsibleContent>
      </Collapsible>

      <AlertDialog
        open={!!deleteTaskId}
        onOpenChange={(open) => !open && setDeleteTaskId(null)}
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
            <AlertDialogClose onClick={handleDeleteTask}>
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
