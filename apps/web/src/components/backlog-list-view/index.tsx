import {
  closestCorners,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  type UniqueIdentifier,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { snapCenterToCursor } from "@dnd-kit/modifiers";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { useNavigate } from "@tanstack/react-router";
import { produce } from "immer";
import { Archive, ChevronRight, Clock, Flag, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { priorityColorsTaskCard } from "@/constants/priority-colors";
import { useUpdateTask } from "@/hooks/mutations/task/use-update-task";
import { useRegisterShortcuts } from "@/hooks/use-keyboard-shortcuts";
import { cn } from "@/lib/cn";
import useBacklogBulkSelectionStore from "@/store/backlog-bulk-selection";
import useProjectStore from "@/store/project";
import type { ProjectWithTasks } from "@/types/project";
import type Sprint from "@/types/sprint";
import type Task from "@/types/task";
import BacklogBulkToolbar from "../bulk-selection/backlog-bulk-toolbar";
import CreateTaskModal from "../shared/modals/create-task-modal";
import SprintBlock from "../sprint/sprint-block";
import BacklogTaskRow from "./backlog-task-row";

// Helper to build task tree hierarchy
function buildTaskTree(tasks: Task[]): Array<Task & { children?: any[] }> {
  const taskMap = new Map<string, Task & { children?: any[] }>();
  const roots: Array<Task & { children?: any[] }> = [];

  for (const task of tasks) {
    taskMap.set(task.id, { ...task, children: [] });
  }

  for (const node of taskMap.values()) {
    if (node.parentId && taskMap.has(node.parentId)) {
      const parent = taskMap.get(node.parentId);
      if (parent) {
        parent.children = parent.children || [];
        parent.children.push(node);
      }
    } else {
      roots.push(node);
    }
  }

  const sortNodes = (nodes: Array<Task & { children?: any[] }>) => {
    nodes.sort((a, b) => {
      const posA = a.position ?? 0;
      const posB = b.position ?? 0;
      if (posA !== posB) return posA - posB;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });
    for (const node of nodes) {
      if (node.children && node.children.length > 0) {
        sortNodes(node.children);
      }
    }
  };

  sortNodes(roots);
  return roots;
}

type BacklogListViewProps = {
  project?: ProjectWithTasks;
  sprints: Sprint[];
  onEditSprint: (sprint: Sprint) => void;
  onStartSprint?: (sprint: Sprint) => void;
  onCompleteSprint?: (sprint: Sprint) => void;
  onDeleteSprint?: (sprint: Sprint) => void;
  onCreateSprintIssue: (sprint: Sprint) => void;
  disableDragDrop?: boolean;
};

function BacklogListView({
  project,
  sprints,
  onEditSprint,
  onStartSprint,
  onCompleteSprint,
  onDeleteSprint,
  onCreateSprintIssue,
  disableDragDrop = false,
}: BacklogListViewProps) {
  const { t } = useTranslation();
  const { mutate: updateTask } = useUpdateTask();
  const { setProject } = useProjectStore();
  const {
    setAvailableTasks,
    focusNext,
    focusPrevious,
    focusedTaskId,
    clearFocus,
  } = useBacklogBulkSelectionStore();
  const navigate = useNavigate();
  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null);
  const [overColumnId, setOverColumnId] = useState<string | null>(null);
  const [expandedSections, setExpandedSections] = useState<
    Record<string, boolean>
  >({
    backlog: true,
    completed: true,
  });
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [activeColumn, setActiveColumn] = useState<string | null>(null);

  const allTasks = useMemo(() => {
    if (!project) return [];
    const columnTasks = (project.columns || []).flatMap(
      (col) => col.tasks || [],
    );
    return [
      ...(project.plannedTasks || []),
      ...(project.archivedTasks || []),
      ...columnTasks,
    ];
  }, [project]);

  const doneSlugs = useMemo(() => {
    if (!project) return new Set<string>(["done"]);
    const slugs = (project.columns || [])
      .filter((col) => col.isFinal || col.slug === "done")
      .map((col) => col.slug);
    if (slugs.length === 0) {
      slugs.push("done");
    }
    return new Set(slugs);
  }, [project]);

  const plannedTasks = useMemo(() => {
    return allTasks.filter(
      (task) => task.sprintId === null && !doneSlugs.has(task.status),
    );
  }, [allTasks, doneSlugs]);

  const plannedTasksTree = useMemo(() => {
    return buildTaskTree(plannedTasks);
  }, [plannedTasks]);

  const archivedTasks = useMemo(() => {
    return allTasks.filter((task) => {
      const isDone = doneSlugs.has(task.status);
      if (!isDone) return false;
      if (!task.sprintId) return true;
      const sprint = sprints.find((s) => s.id === task.sprintId);
      return !sprint || sprint.status === "completed";
    });
  }, [allTasks, sprints, doneSlugs]);

  const archivedTasksTree = useMemo(() => {
    return buildTaskTree(archivedTasks);
  }, [archivedTasks]);

  const activeTask = useMemo(() => {
    if (!activeId) return undefined;
    return allTasks.find((task) => task.id === activeId);
  }, [allTasks, activeId]);

  useEffect(() => {
    const visibleTaskIds: string[] = [];
    if (expandedSections.backlog) {
      visibleTaskIds.push(...plannedTasks.map((task) => task.id));
    }
    if (expandedSections.completed) {
      visibleTaskIds.push(...archivedTasks.map((task) => task.id));
    }
    setAvailableTasks(visibleTaskIds);
  }, [plannedTasks, archivedTasks, expandedSections, setAvailableTasks]);

  useEffect(() => {
    clearFocus();
  }, [clearFocus]);

  useRegisterShortcuts({
    shortcuts: {
      j: () => {
        focusNext();
        const state = useBacklogBulkSelectionStore.getState();
        if (state.focusedTaskId) {
          navigate({ to: ".", search: { taskId: state.focusedTaskId } });
        }
      },
      k: () => {
        focusPrevious();
        const state = useBacklogBulkSelectionStore.getState();
        if (state.focusedTaskId) {
          navigate({ to: ".", search: { taskId: state.focusedTaskId } });
        }
      },
      Enter: () => {
        if (focusedTaskId && project) {
          navigate({
            to: "/dashboard/workspace/$workspaceId/project/$projectId/task/$taskId",
            params: {
              workspaceId: project.workspaceId,
              projectId: project.id,
              taskId: focusedTaskId,
            },
          });
        }
      },
    },
  });

  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: { distance: disableDragDrop ? 999999 : 8 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: disableDragDrop ? 999999 : 200,
        tolerance: 8,
      },
    }),
    useSensor(KeyboardSensor),
  );

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(event.active.id);
  };

  const handleDragOver = (event: DragOverEvent) => {
    const { over } = event;
    if (!over || !activeId) {
      setOverColumnId(null);
      return;
    }

    if (over.id === "backlog" || over.id === "completed") {
      setOverColumnId(over.id.toString());
      return;
    }

    const taskId = over.id.toString();

    if (plannedTasks.some((task) => task.id === taskId)) {
      setOverColumnId("backlog");
    } else if (archivedTasks.some((task) => task.id === taskId)) {
      setOverColumnId("completed");
    } else {
      setOverColumnId(null);
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);
    setOverColumnId(null);

    if (!over || !project) return;

    const activeTaskId = active.id.toString();
    const overId = over.id.toString();

    if (activeTaskId === overId) return;

    const activeTask = allTasks.find((task) => task.id === activeTaskId);
    if (!activeTask) return;

    // Determine target sprintId and status
    let targetSprintId: string | null = activeTask.sprintId || null;
    let targetStatus = activeTask.status;

    if (overId === "backlog" || overId === "planned") {
      targetSprintId = null;
      targetStatus = "planned";
    } else if (overId === "completed" || overId === "archived") {
      targetSprintId = null;
      targetStatus = "done";
    } else if (sprints.some((s) => s.id === overId)) {
      targetSprintId = overId;
      if (activeTask.status === "planned") {
        targetStatus = "to-do";
      }
    } else {
      // Over another task
      const overTask = allTasks.find((t) => t.id === overId);
      if (overTask) {
        targetSprintId = overTask.sprintId || null;
        if (overTask.sprintId) {
          if (activeTask.status === "planned") {
            targetStatus = "to-do";
          }
        } else {
          if (overTask.status === "planned") {
            targetStatus = "planned";
          } else {
            targetStatus = "done";
          }
        }
      }
    }

    // Optimistic local update
    const updatedProject = produce(project, (draft) => {
      let foundTask: Task | undefined;
      let sourceTaskIndex = -1;

      // 1. Search in plannedTasks
      sourceTaskIndex =
        draft.plannedTasks?.findIndex((t) => t.id === activeTaskId) ?? -1;
      if (sourceTaskIndex !== -1) {
        foundTask = draft.plannedTasks?.[sourceTaskIndex];
        draft.plannedTasks?.splice(sourceTaskIndex, 1);
      }

      // 2. Search in archivedTasks if not found
      if (!foundTask) {
        sourceTaskIndex =
          draft.archivedTasks?.findIndex((t) => t.id === activeTaskId) ?? -1;
        if (sourceTaskIndex !== -1) {
          foundTask = draft.archivedTasks?.[sourceTaskIndex];
          draft.archivedTasks?.splice(sourceTaskIndex, 1);
        }
      }

      // 3. Search in column tasks if not found
      if (!foundTask && draft.columns) {
        for (const col of draft.columns) {
          sourceTaskIndex = col.tasks.findIndex((t) => t.id === activeTaskId);
          if (sourceTaskIndex !== -1) {
            foundTask = col.tasks[sourceTaskIndex];
            col.tasks.splice(sourceTaskIndex, 1);
            break;
          }
        }
      }

      if (!foundTask) return;

      foundTask.sprintId = targetSprintId;
      foundTask.status = targetStatus;

      if (targetSprintId === null) {
        const destTasks =
          targetStatus === "planned"
            ? draft.plannedTasks || []
            : draft.archivedTasks || [];
        let destinationIndex = destTasks.findIndex((t) => t.id === overId);

        if (
          activeTask.status === targetStatus &&
          sourceTaskIndex !== -1 &&
          destinationIndex !== -1
        ) {
          if (sourceTaskIndex <= destinationIndex) {
            destinationIndex += 1;
          }
        } else {
          destinationIndex = destTasks.length;
        }

        if (targetStatus === "planned") {
          draft.plannedTasks = draft.plannedTasks || [];
          draft.plannedTasks.splice(destinationIndex, 0, foundTask);

          // Update position for backend persistence
          draft.plannedTasks.forEach((t, index) => {
            updateTask({ ...t, position: index });
          });
        } else {
          draft.archivedTasks = draft.archivedTasks || [];
          draft.archivedTasks.splice(destinationIndex, 0, foundTask);

          draft.archivedTasks.forEach((t, index) => {
            updateTask({ ...t, position: index });
          });
        }
      } else {
        // Drop inside a sprint
        if (draft.columns) {
          const col =
            draft.columns.find((c) => c.slug === targetStatus) ||
            draft.columns.find((c) => c.slug === "to-do") ||
            draft.columns[0];
          if (col) {
            col.tasks = [...col.tasks, foundTask];
          }
        }
        // Save to DB
        updateTask({
          ...foundTask,
          sprintId: targetSprintId,
          status: targetStatus,
        });
      }
    });

    setProject(updatedProject);
  };

  const toggleSection = (sectionId: string) => {
    setExpandedSections((prev) => ({
      ...prev,
      [sectionId]: !prev[sectionId],
    }));
  };

  function BacklogSection({
    sectionId,
    title,
    icon: IconComponent,
    tasks,
    showAddButton = false,
  }: {
    sectionId: string;
    title: string;
    icon: typeof Clock;
    tasks: any[];
    showAddButton?: boolean;
  }) {
    const { setNodeRef } = useDroppable({
      id: sectionId,
      data: {
        type: "column",
        column: { id: sectionId, name: title },
      },
    });

    const showDropIndicator = activeId && overColumnId === sectionId;

    return (
      <div
        className={cn(
          "border-b border-border/50 transition-all duration-200 overflow-auto",
          showDropIndicator && "border-l-4 border-l-ring bg-accent/35",
        )}
      >
        <div className="flex items-center justify-between py-2 px-4 bg-muted/60 border-b border-border/50">
          <button
            type="button"
            onClick={() => toggleSection(sectionId)}
            className="flex items-center gap-2 text-sm font-medium text-foreground hover:text-foreground transition-colors"
          >
            <ChevronRight
              className={cn(
                "w-3 h-3 transition-transform",
                expandedSections[sectionId] && "rotate-90",
              )}
            />
            <div className="flex items-center gap-2 h-4">
              <IconComponent className="w-4 h-4 flex-shrink-0 text-muted-foreground" />
              <div className="flex items-center gap-1">
                <span className="mt-1 mr-1">
                  {t(`tasks:backlog.sections.${sectionId}`, {
                    defaultValue: title,
                  })}
                </span>
                <span className="text-xs text-muted-foreground mt-0.5">
                  {tasks.length}
                </span>
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1">
            {showAddButton && (
              <button
                type="button"
                onClick={() => {
                  setIsTaskModalOpen(true);
                  setActiveColumn("planned");
                }}
                className="p-1 hover:bg-accent rounded text-muted-foreground hover:text-foreground transition-colors"
                title={t("tasks:backlog.addTask")}
              >
                <Plus className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {expandedSections[sectionId] && (
          <div
            ref={setNodeRef}
            className="bg-card max-h-[380px] overflow-y-auto scrollbar-thin"
          >
            <SortableContext
              items={tasks}
              strategy={verticalListSortingStrategy}
            >
              {tasks.map((task) => (
                <BacklogTaskRow
                  key={task.id}
                  task={task}
                  depth={0}
                  allTasks={allTasks}
                  disableDragDrop={
                    sectionId === "backlog" ||
                    sectionId === "completed" ||
                    disableDragDrop
                  }
                />
              ))}
            </SortableContext>

            {tasks.length === 0 && (
              <div className="py-6 px-4 text-center text-xs text-muted-foreground">
                {t("tasks:backlog.noTasksInSection", {
                  section: t(`tasks:backlog.sections.${sectionId}`, {
                    defaultValue: title,
                  }).toLowerCase(),
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  if (!project) {
    return null;
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      modifiers={[snapCenterToCursor]}
    >
      <div className="w-full h-full overflow-auto bg-muted/20 p-3 md:p-4 flex flex-col gap-4">
        {sprints.length > 0 && (
          <div className="flex flex-col gap-3 shrink-0">
            {sprints.map((sprint) => {
              const sprintTasksFlat = allTasks.filter(
                (task) => task.sprintId === sprint.id,
              );
              const sprintTasksTree = buildTaskTree(sprintTasksFlat);
              return (
                <SprintBlock
                  key={sprint.id}
                  sprint={sprint}
                  tasks={sprintTasksTree}
                  issueCount={sprintTasksFlat.length}
                  onEdit={onEditSprint}
                  onStart={onStartSprint}
                  onComplete={onCompleteSprint}
                  onDelete={onDeleteSprint}
                  onCreateIssue={onCreateSprintIssue}
                  allTasks={allTasks}
                  disableDragDrop={true}
                />
              );
            })}
          </div>
        )}

        <div className="divide-y divide-border/50 border border-border/80 rounded-lg bg-card overflow-hidden shrink-0">
          <BacklogSection
            sectionId="backlog"
            title={t("tasks:backlog.sections.backlog")}
            icon={Clock}
            tasks={plannedTasksTree}
            showAddButton={true}
            totalCount={plannedTasks.length}
          />

          <BacklogSection
            sectionId="completed"
            title={t("tasks:backlog.sections.completed")}
            icon={Archive}
            tasks={archivedTasksTree}
            showAddButton={false}
            totalCount={archivedTasks.length}
          />
        </div>
      </div>

      <DragOverlay>
        {activeTask && (
          <div className="bg-card border border-border rounded-lg shadow-lg p-2 max-w-[200px] cursor-grabbing">
            <div className="flex items-center gap-2">
              <div className="flex-shrink-0">
                <Flag
                  className={cn(
                    "w-3 h-3",
                    priorityColorsTaskCard[
                      activeTask.priority as keyof typeof priorityColorsTaskCard
                    ],
                  )}
                />
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-mono text-muted-foreground">
                    {project?.slug}-{activeTask.number}
                  </span>
                  <span className="text-xs text-foreground truncate">
                    {activeTask.title}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </DragOverlay>

      <CreateTaskModal
        open={isTaskModalOpen}
        projectId={project?.id}
        onClose={() => setIsTaskModalOpen(false)}
        status={activeColumn ?? "to-do"}
      />

      <BacklogBulkToolbar />
    </DndContext>
  );
}

export default BacklogListView;
