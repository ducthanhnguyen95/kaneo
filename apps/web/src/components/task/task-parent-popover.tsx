import { Check, Search, X } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useUpdateTask } from "@/hooks/mutations/task/use-update-task";
import useGetProject from "@/hooks/queries/project/use-get-project";
import { useGetTasks } from "@/hooks/queries/task/use-get-tasks";
import useActiveWorkspace from "@/hooks/queries/workspace/use-active-workspace";
import { toast } from "@/lib/toast";
import type Task from "@/types/task";
import TaskTypeBadge from "./task-type-badge";

type TaskParentPopoverProps = {
  // Mode 1: Edit an existing task
  task?: Task;
  workspaceId?: string;

  // Mode 2: Form control (e.g. in CreateTaskModal)
  projectId?: string;
  currentType?: string;
  parentId?: string | null;
  onChange?: (parentId: string | null) => void;

  children: React.ReactNode;
};

function isValidParent(
  childType: string,
  parentType: string | null | undefined,
): boolean {
  if (!parentType) return true;
  if (childType === "epic") return false;
  if (childType === "story") return parentType === "epic";
  if (
    childType === "task" ||
    childType === "bug" ||
    childType === "change_request" ||
    childType === "uat_bug" ||
    childType === "other"
  ) {
    return parentType === "epic" || parentType === "story";
  }
  if (childType === "subtask") {
    return (
      parentType === "task" ||
      parentType === "bug" ||
      parentType === "change_request" ||
      parentType === "uat_bug" ||
      parentType === "other"
    );
  }
  return true;
}

export default function TaskParentPopover({
  task,
  workspaceId,
  projectId,
  currentType,
  parentId,
  onChange,
  children,
}: TaskParentPopoverProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [showDone, setShowDone] = useState(false);

  const { data: activeWorkspace } = useActiveWorkspace();
  const resolvedWorkspaceId = workspaceId || activeWorkspace?.id || "";
  const resolvedProjectId = task ? task.projectId : projectId || "";
  const resolvedType = task ? task.type : currentType || "task";
  const resolvedParentId = task ? task.parentId : parentId;

  const { data: project } = useGetProject({
    id: resolvedProjectId,
    workspaceId: resolvedWorkspaceId,
  });
  const { data: projectTasksData } = useGetTasks(resolvedProjectId, {
    types: "epic,story,task,subtask,bug,change_request,uat_bug,other",
  });
  const { mutateAsync: updateTask } = useUpdateTask();

  const projectSlug = project?.slug || "";

  const projectTasks = useMemo(() => {
    if (!projectTasksData) return [];
    const colTasks =
      projectTasksData.columns?.flatMap((col: any) => col.tasks) || [];
    const planned = projectTasksData.plannedTasks || [];
    const archived = projectTasksData.archivedTasks || [];
    return [...colTasks, ...planned, ...archived];
  }, [projectTasksData]);

  const selectedParent = useMemo(() => {
    if (!resolvedParentId) return null;
    return projectTasks.find((t) => t.id === resolvedParentId);
  }, [resolvedParentId, projectTasks]);

  const candidates = useMemo(() => {
    return projectTasks.filter((t) => {
      // Exclude self if editing an existing task
      if (task && t.id === task.id) return false;

      // Filter by matrix hierarchy rules
      if (!isValidParent(resolvedType, t.type)) return false;

      // Filter by Done status if checkbox is unchecked
      if (!showDone && t.status === "done") return false;

      return true;
    });
  }, [projectTasks, task, resolvedType, showDone]);

  const searchedCandidates = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return candidates;

    // If query matches the selected parent's title or full display name exactly,
    // show all candidates so the user doesn't get a filtered list of only 1 item.
    if (selectedParent) {
      const selectedText = selectedParent.title.toLowerCase();
      const selectedFullText =
        `${projectSlug}-${selectedParent.number} ${selectedParent.title}`.toLowerCase();
      if (query === selectedText || query === selectedFullText) {
        return candidates;
      }
    }

    return candidates.filter((c) => {
      const key = `${projectSlug}-${c.number}`.toLowerCase();
      const title = c.title.toLowerCase();
      return title.includes(query) || key.includes(query);
    });
  }, [candidates, searchQuery, projectSlug, selectedParent]);

  const sortedCandidates = useMemo(() => {
    return [...searchedCandidates].sort((a, b) => {
      const dateA = new Date(a.updatedAt || a.createdAt).getTime();
      const dateB = new Date(b.updatedAt || b.createdAt).getTime();
      return dateB - dateA;
    });
  }, [searchedCandidates]);

  const handleParentSelect = useCallback(
    async (newParentId: string | null) => {
      if (task) {
        try {
          await updateTask({
            ...task,
            parentId: newParentId,
          });
          setOpen(false);
        } catch (error) {
          toast.error(
            error instanceof Error
              ? error.message
              : t("tasks:popover.parent.updateError", {
                  defaultValue: "Failed to update parent issue",
                }),
          );
        }
      } else {
        onChange?.(newParentId);
        setOpen(false);
      }
    },
    [task, updateTask, onChange, t],
  );

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      setOpen(nextOpen);
      if (nextOpen) {
        if (selectedParent) {
          setSearchQuery(
            `${projectSlug}-${selectedParent.number} ${selectedParent.title}`,
          );
        } else {
          setSearchQuery("");
        }
      }
    },
    [selectedParent, projectSlug],
  );

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <div className="flex flex-col">
          <div className="flex items-center gap-2 p-2 border-b border-border relative">
            <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            <input
              // biome-ignore lint/a11y/noAutofocus: focus search input on popover open
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={(e) => e.target.select()}
              placeholder={t("tasks:properties.searchParent")}
              className="w-full bg-transparent border-none text-foreground text-xs focus:outline-none placeholder:text-muted-foreground pr-6"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSearchQuery("");
                  handleParentSelect(null);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 px-3 py-1.5 border-b border-border text-xs text-muted-foreground">
            <Checkbox
              id="show-done-parent"
              checked={showDone}
              onCheckedChange={(checked) => setShowDone(checked === true)}
            />
            <label
              htmlFor="show-done-parent"
              className="cursor-pointer select-none"
            >
              {t("tasks:properties.showDone")}
            </label>
          </div>

          <div className="max-h-60 overflow-y-auto py-1 px-1">
            {sortedCandidates.length === 0 ? (
              <div className="px-3 py-2 text-xs text-muted-foreground text-center">
                {t("tasks:properties.noParentsFound")}
              </div>
            ) : (
              sortedCandidates.map((cand) => (
                <Button
                  key={cand.id}
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start gap-2 h-8 px-2 rounded hover:bg-accent/50 text-left"
                  onClick={() => handleParentSelect(cand.id)}
                >
                  <div className="w-3.5 flex justify-center shrink-0">
                    <TaskTypeBadge type={cand.type} />
                  </div>
                  <span className="font-semibold text-foreground/80 shrink-0 text-xs">
                    {projectSlug}-{cand.number}
                  </span>
                  <span className="text-xs truncate text-foreground/75 flex-1 text-left">
                    {cand.title}
                  </span>
                  {resolvedParentId === cand.id && (
                    <Check className="ml-auto h-3.5 w-3.5 shrink-0 text-primary" />
                  )}
                </Button>
              ))
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
