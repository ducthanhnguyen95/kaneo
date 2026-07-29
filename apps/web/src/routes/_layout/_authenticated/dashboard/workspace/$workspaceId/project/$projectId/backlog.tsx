import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { addWeeks, endOfWeek, isWithinInterval, startOfWeek } from "date-fns";
import { produce } from "immer";
import { Eye, EyeOff, Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import BacklogListView from "@/components/backlog-list-view";
import ProjectLayout from "@/components/common/project-layout";
import SortControl from "@/components/common/sort-control";
import TaskFilterControl from "@/components/common/task-filter-control";
import PageTitle from "@/components/page-title";
import CreateTaskModal from "@/components/shared/modals/create-task-modal";
import SprintCompleteDialog from "@/components/sprint/sprint-complete-dialog";
import SprintEditDialog from "@/components/sprint/sprint-edit-dialog";
import TaskDetailsSheet from "@/components/task/task-details-sheet";
import { Button } from "@/components/ui/button";
import { shortcuts } from "@/constants/shortcuts";
import useCompleteSprint from "@/hooks/mutations/sprint/use-complete-sprint";
import useCreateSprint from "@/hooks/mutations/sprint/use-create-sprint";
import useDeleteSprint from "@/hooks/mutations/sprint/use-delete-sprint";
import { useUpdateTask } from "@/hooks/mutations/task/use-update-task";
import useGetLabelsByWorkspace from "@/hooks/queries/label/use-get-labels-by-workspace";
import { useGetSprints } from "@/hooks/queries/sprint/use-get-sprints";
import { useGetTasks } from "@/hooks/queries/task/use-get-tasks";
import { useGetActiveWorkspaceUsers } from "@/hooks/queries/workspace-users/use-get-active-workspace-users";
import { useRegisterShortcuts } from "@/hooks/use-keyboard-shortcuts";
import { DUE_DATE_FILTER_VALUES } from "@/hooks/use-task-filters";
import type { SortConfig } from "@/lib/sort-tasks";
import { sortTasks } from "@/lib/sort-tasks";
import { toast } from "@/lib/toast";
import useProjectStore from "@/store/project";
import { useUserPreferencesStore } from "@/store/user-preferences";
import type Sprint from "@/types/sprint";
import type Task from "@/types/task";

type BacklogSearchParams = {
  taskId?: string;
};

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/workspace/$workspaceId/project/$projectId/backlog",
)({
  component: RouteComponent,
  validateSearch: (search: Record<string, unknown>): BacklogSearchParams => ({
    taskId: typeof search.taskId === "string" ? search.taskId : undefined,
  }),
});

function RouteComponent() {
  const { t } = useTranslation();
  const { projectId, workspaceId } = Route.useParams();
  const { taskId } = Route.useSearch();
  const navigate = useNavigate();
  const { data } = useGetTasks(projectId, {
    types: "epic,story,task,subtask,bug,change_request,uat_bug,other",
  });
  const { project, setProject } = useProjectStore();
  const weekStartsOn = useUserPreferencesStore((state) => state.weekStartsOn);
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [defaultSprintId, setDefaultSprintId] = useState<string | null>(null);
  const { mutate: updateTask } = useUpdateTask();

  const { data: sprints = [] } = useGetSprints(projectId);
  const sprintList = sprints as unknown as Sprint[];
  const [showCompletedSprints, setShowCompletedSprints] = useState<boolean>(
    () => {
      if (typeof window !== "undefined") {
        const saved = localStorage.getItem("kaneo:show-completed-sprints");
        return saved === "true";
      }
      return false;
    },
  );

  const handleToggleCompletedSprints = () => {
    setShowCompletedSprints((prev) => {
      const next = !prev;
      localStorage.setItem("kaneo:show-completed-sprints", String(next));
      return next;
    });
  };

  const visibleSprints = useMemo(() => {
    if (showCompletedSprints) return sprintList;
    return sprintList.filter((sprint) => sprint.status !== "completed");
  }, [sprintList, showCompletedSprints]);

  const { mutateAsync: createSprint, isPending: isCreatingSprint } =
    useCreateSprint();
  const [editingSprint, setEditingSprint] = useState<Sprint | null>(null);
  const [startingSprint, setStartingSprint] = useState<Sprint | null>(null);
  const { mutateAsync: completeSprint } = useCompleteSprint(projectId);
  const [completingSprint, setCompletingSprint] = useState<Sprint | null>(null);
  const [incompleteTasksForComplete, setIncompleteTasksForComplete] = useState<
    Task[]
  >([]);
  const { mutateAsync: deleteSprint } = useDeleteSprint(projectId);

  const handleDeleteSprint = async (sprint: Sprint) => {
    try {
      await deleteSprint({ id: sprint.id });
      toast.success("Sprint deleted successfully");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete sprint",
      );
    }
  };

  const handleStartSprint = (sprint: Sprint) => {
    const hasActive = sprintList.some((s) => s.status === "active");
    if (hasActive) {
      toast.error(
        "An active sprint already exists. Please complete it before starting a new one.",
      );
      return;
    }
    setStartingSprint(sprint);
  };

  const handleCompleteSprint = async (sprint: Sprint) => {
    const columnTasks = (project?.columns || []).flatMap(
      (col) => col.tasks || [],
    );
    const allTasks = [
      ...(project?.plannedTasks || []),
      ...(project?.archivedTasks || []),
      ...columnTasks,
    ];

    const doneSlugsList = (project?.columns || [])
      .filter((col) => col.isFinal || col.slug === "done")
      .map((col) => col.slug);
    if (doneSlugsList.length === 0) {
      doneSlugsList.push("done");
    }
    const finalSlugsSet = new Set(doneSlugsList);

    const incomplete = allTasks.filter(
      (task) => task.sprintId === sprint.id && !finalSlugsSet.has(task.status),
    );

    if (incomplete.length === 0) {
      try {
        await completeSprint({ id: sprint.id, destinationSprintId: null });
        toast.success("Sprint completed successfully");
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to complete sprint",
        );
      }
    } else {
      setIncompleteTasksForComplete(incomplete);
      setCompletingSprint(sprint);
    }
  };

  const handleCreateSprint = async () => {
    try {
      await createSprint({ projectId });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("tasks:sprint.errors.generic"),
      );
    }
  };
  const [sort, setSort] = useState<SortConfig>({
    field: "position",
    direction: "asc",
  });

  const { data: users } = useGetActiveWorkspaceUsers(workspaceId);
  const { data: workspaceLabels = [] } = useGetLabelsByWorkspace(workspaceId);
  const queryClient = useQueryClient();

  const handleCloseTaskSheet = useCallback(() => {
    navigate({
      to: ".",
      search: {},
      replace: true,
    });
  }, [navigate]);

  const { setViewMode } = useUserPreferencesStore();

  useRegisterShortcuts({
    sequentialShortcuts: {
      [shortcuts.view.prefix]: {
        [shortcuts.view.board]: () => {
          setViewMode("board");
          navigate({
            to: "/dashboard/workspace/$workspaceId/project/$projectId/board",
            params: { workspaceId, projectId },
          });
        },
        [shortcuts.view.list]: () => {
          setViewMode("list");
          navigate({
            to: "/dashboard/workspace/$workspaceId/project/$projectId/board",
            params: { workspaceId, projectId },
          });
        },
        [shortcuts.view.gantt]: () => {
          navigate({
            to: "/dashboard/workspace/$workspaceId/project/$projectId/gantt",
            params: { workspaceId, projectId },
          });
        },
        [shortcuts.view.backlog]: () => {},
      },
    },
  });

  const [filters, setFilters] = useState({
    status: null as string[] | null,
    priority: null as string[] | null,
    assignee: null as string[] | null,
    dueDate: null as string[] | null,
    labels: null as string[] | null,
    sprint: null as string[] | null,
    type: null as string[] | null,
  });

  const updateFilter = (key: string, value: string[] | null) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const updateLabelFilter = (labelId: string) => {
    setFilters((prev) => {
      const currentLabels = prev.labels || [];
      const isSelected = currentLabels.includes(labelId);
      const next = isSelected
        ? currentLabels.filter((id) => id !== labelId)
        : [...currentLabels, labelId];
      return { ...prev, labels: next.length > 0 ? next : null };
    });
  };

  const clearFilters = () => {
    setFilters({
      status: null,
      priority: null,
      assignee: null,
      dueDate: null,
      labels: null,
      sprint: null,
      type: null,
    });
  };

  const hasActiveFilters = Object.values(filters).some((filter) =>
    Array.isArray(filter) ? filter.length > 0 : filter !== null,
  );

  useEffect(() => {
    if (data) {
      setProject(data);
    }
  }, [data, setProject]);

  const getTaskLabels = useCallback(
    (taskId: string) => {
      const queryKey = ["labels", taskId];
      const cachedData = queryClient.getQueryData(queryKey) as
        | Array<{ id: string; name: string; color: string }>
        | undefined;
      return cachedData || [];
    },
    [queryClient],
  );

  const filteredProject = useMemo(() => {
    if (!project) return null;

    const filterTasks = (tasks: Task[]) => {
      return tasks.filter((task) => {
        if (
          filters.status &&
          filters.status.length > 0 &&
          !filters.status.includes(task.status)
        ) {
          return false;
        }

        if (
          filters.priority &&
          filters.priority.length > 0 &&
          !filters.priority.includes(task.priority ?? "")
        ) {
          return false;
        }

        if (
          filters.assignee &&
          filters.assignee.length > 0 &&
          !filters.assignee.includes(task.userId ?? "")
        ) {
          return false;
        }

        if (
          filters.type &&
          filters.type.length > 0 &&
          !filters.type.includes(task.type)
        ) {
          return false;
        }

        if (filters.dueDate && filters.dueDate.length > 0) {
          const today = new Date();
          const taskDate = task.dueDate ? new Date(task.dueDate) : null;

          const matchesAnyDueDate = filters.dueDate.some((dueDateFilter) => {
            if (dueDateFilter === DUE_DATE_FILTER_VALUES.noDueDate) {
              return !task.dueDate;
            }

            if (!taskDate) {
              return false;
            }

            switch (dueDateFilter) {
              case DUE_DATE_FILTER_VALUES.dueThisWeek: {
                const weekStart = startOfWeek(today, { weekStartsOn });
                const weekEnd = endOfWeek(today, { weekStartsOn });
                return isWithinInterval(taskDate, {
                  start: weekStart,
                  end: weekEnd,
                });
              }
              case DUE_DATE_FILTER_VALUES.dueNextWeek: {
                const nextWeekStart = startOfWeek(addWeeks(today, 1), {
                  weekStartsOn,
                });
                const nextWeekEnd = endOfWeek(addWeeks(today, 1), {
                  weekStartsOn,
                });
                return isWithinInterval(taskDate, {
                  start: nextWeekStart,
                  end: nextWeekEnd,
                });
              }
              default:
                return false;
            }
          });

          if (!matchesAnyDueDate) {
            return false;
          }
        }

        if (filters.labels && filters.labels.length > 0) {
          const taskLabels = getTaskLabels(task.id);
          const taskLabelIds = taskLabels.map((label) => label.id);
          const hasMatchingLabel = filters.labels.some((filterLabelId) =>
            taskLabelIds.includes(filterLabelId),
          );
          if (!hasMatchingLabel) {
            return false;
          }
        }

        if (filters.sprint && filters.sprint.length > 0) {
          const matchesAnySprint = filters.sprint.some((sprintFilter) => {
            if (sprintFilter === "no-sprints") {
              return !task.sprintId;
            }
            return task.sprintId === sprintFilter;
          });
          if (!matchesAnySprint) {
            return false;
          }
        }

        return true;
      });
    };

    return {
      ...project,
      columns:
        project.columns?.map((column) => ({
          ...column,
          tasks: filterTasks(column.tasks || []),
        })) ?? [],
      plannedTasks: filterTasks(project.plannedTasks || []),
      archivedTasks: filterTasks(project.archivedTasks || []),
    };
  }, [project, filters, getTaskLabels, weekStartsOn]);

  const sortedProject = useMemo(() => {
    if (!filteredProject) return null;
    if (sort.field === "position") return filteredProject;
    return {
      ...filteredProject,
      columns: filteredProject.columns.map((column) => ({
        ...column,
        tasks: sortTasks(column.tasks || [], sort),
      })),
      plannedTasks: sortTasks(filteredProject.plannedTasks || [], sort),
      archivedTasks: sortTasks(filteredProject.archivedTasks || [], sort),
    };
  }, [filteredProject, sort]);

  const _handleMoveAllPlannedToTodo = () => {
    if (!project) return;

    const plannedTasks = project.plannedTasks || [];

    if (plannedTasks.length === 0) {
      toast.info(t("tasks:backlog.noTasksToMove"));
      return;
    }

    if (
      !confirm(
        t("tasks:backlog.moveAllConfirm", { count: plannedTasks.length }),
      )
    ) {
      return;
    }

    for (const task of plannedTasks) {
      updateTask({
        ...task,
        status: "to-do",
      });
    }

    const updatedProject = produce(project, (draft) => {
      const todoColumn = draft.columns?.find((col) => col.id === "to-do");
      if (todoColumn && draft.plannedTasks) {
        todoColumn.tasks.push(
          ...draft.plannedTasks.map((task) => ({
            ...task,
            status: "to-do",
          })),
        );

        draft.plannedTasks = [];
      }
    });

    setProject(updatedProject);
    toast.success(
      t("tasks:backlog.moveAllSuccess", { count: plannedTasks.length }),
    );
  };

  return (
    <ProjectLayout
      projectId={projectId}
      workspaceId={workspaceId}
      activeView="backlog"
    >
      <PageTitle
        title={t("tasks:backlog.pageTitle", { name: project?.name })}
      />
      <div className="relative flex flex-col h-full min-h-0 overflow-hidden">
        <div className="border-border/80 border-b bg-card/80 backdrop-blur supports-[backdrop-filter]:bg-card/70">
          <div className="flex min-h-12 items-center px-3 py-2 md:px-4">
            <div className="flex w-full items-center gap-2">
              <div className="flex w-full flex-wrap items-center gap-1.5">
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => setIsTaskModalOpen(true)}
                  className="h-6 px-2 text-xs text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                >
                  <Plus className="h-3 w-3 mr-1" />
                  {t("tasks:backlog.plan")}
                </Button>

                <Button
                  variant="outline"
                  size="xs"
                  onClick={handleCreateSprint}
                  disabled={isCreatingSprint}
                  className="h-6 px-2 text-xs"
                >
                  <Plus className="h-3 w-3 mr-1" />
                  {t("tasks:sprint.actions.create")}
                </Button>

                <TaskFilterControl
                  project={project}
                  filters={filters}
                  updateFilter={updateFilter as any}
                  updateLabelFilter={updateLabelFilter}
                  clearFilters={clearFilters}
                  hasActiveFilters={hasActiveFilters}
                  users={users}
                  workspaceLabels={workspaceLabels}
                >
                  <SortControl sort={sort} onSortChange={setSort} />

                  <Button
                    variant="outline"
                    size="xs"
                    onClick={handleToggleCompletedSprints}
                    className="h-7 gap-2 px-2.5 text-xs font-medium text-foreground"
                    title={
                      showCompletedSprints
                        ? t("tasks:sprint.actions.hideCompleted", {
                            defaultValue: "Hide completed sprints",
                          })
                        : t("tasks:sprint.actions.showCompleted", {
                            defaultValue: "Show completed sprints",
                          })
                    }
                  >
                    {showCompletedSprints ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {showCompletedSprints
                        ? t("tasks:sprint.actions.hideCompletedShort", {
                            defaultValue: "Hide Completed",
                          })
                        : t("tasks:sprint.actions.showCompletedShort", {
                            defaultValue: "Show Completed",
                          })}
                    </span>
                  </Button>
                </TaskFilterControl>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-col flex-1 min-h-0 bg-card">
          {sortedProject ? (
            <BacklogListView
              project={sortedProject}
              sprints={visibleSprints}
              onEditSprint={setEditingSprint}
              onStartSprint={handleStartSprint}
              onCompleteSprint={handleCompleteSprint}
              onDeleteSprint={handleDeleteSprint}
              onCreateSprintIssue={(sprint) => {
                setDefaultSprintId(sprint.id);
                setIsTaskModalOpen(true);
              }}
              disableDragDrop={sort.field !== "position"}
            />
          ) : (
            <div className="flex h-full items-center justify-center">
              <div className="text-center space-y-4">
                <div className="w-16 h-16 bg-muted rounded-lg animate-pulse mx-auto" />
                <div className="space-y-2">
                  <div className="w-48 h-4 bg-muted rounded animate-pulse mx-auto" />
                  <div className="w-64 h-3 bg-muted rounded animate-pulse mx-auto" />
                </div>
              </div>
            </div>
          )}
        </div>

        <CreateTaskModal
          open={isTaskModalOpen}
          projectId={projectId}
          onClose={() => {
            setIsTaskModalOpen(false);
            setDefaultSprintId(null);
          }}
          status="to-do"
          defaultSprintId={defaultSprintId}
        />

        <SprintEditDialog
          open={editingSprint !== null}
          onClose={() => setEditingSprint(null)}
          projectId={projectId}
          sprint={editingSprint}
          mode="edit"
        />

        <SprintEditDialog
          open={startingSprint !== null}
          onClose={() => setStartingSprint(null)}
          projectId={projectId}
          sprint={startingSprint}
          mode="start"
        />

        <SprintCompleteDialog
          open={completingSprint !== null}
          onClose={() => {
            setCompletingSprint(null);
            setIncompleteTasksForComplete([]);
          }}
          projectId={projectId}
          workspaceId={workspaceId}
          sprint={completingSprint}
          incompleteTasks={incompleteTasksForComplete}
          allSprints={sprintList}
          projectSlug={project?.slug}
        />

        <TaskDetailsSheet
          taskId={taskId}
          projectId={projectId}
          workspaceId={workspaceId}
          onClose={handleCloseTaskSheet}
        />
      </div>
    </ProjectLayout>
  );
}
