import {
  closestCorners,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  type DropAnimation,
  defaultDropAnimationSideEffects,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  type UniqueIdentifier,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { useNavigate } from "@tanstack/react-router";
import { produce } from "immer";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSyncTaskPositions } from "@/hooks/mutations/task/use-sync-task-positions";
import { useGetProjectWorkflow } from "@/hooks/queries/workflow-status/use-get-project-workflow";
import { useRegisterShortcuts } from "@/hooks/use-keyboard-shortcuts";
import useBulkSelectionStore from "@/store/bulk-selection";
import useProjectStore from "@/store/project";
import type { ProjectWithTasks } from "@/types/project";
import type Task from "@/types/task";
import BulkToolbar from "../bulk-selection/bulk-toolbar";
import Column from "./column";
import TaskCard from "./task-card";

type KanbanBoardProps = {
  project: ProjectWithTasks;
  disableDragDrop?: boolean;
};

function KanbanBoard({ project, disableDragDrop = false }: KanbanBoardProps) {
  const { setProject } = useProjectStore();
  const {
    setAvailableTasks,
    focusNext,
    focusPrevious,
    focusedTaskId,
    clearFocus,
  } = useBulkSelectionStore();
  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null);
  // Column currently hovered during a drag. useDroppable's isOver misses this
  // once the pointer is over a task card, so track it from drag events.
  const [overColumnId, setOverColumnId] = useState<string | null>(null);
  const dragOriginRef = useRef<Map<
    string,
    { status: string; position: number | null }
  > | null>(null);
  // Full board state at drag start, restored when the drag is cancelled.
  const dragSnapshotRef = useRef<ProjectWithTasks | null>(null);
  const { mutate: syncTaskPositions } = useSyncTaskPositions();
  const navigate = useNavigate();

  useEffect(() => {
    if (project?.columns) {
      const allTaskIds = project.columns.flatMap((column) =>
        column.tasks.map((task) => task.id),
      );
      setAvailableTasks(allTaskIds);
    }
  }, [project, setAvailableTasks]);

  useEffect(() => {
    clearFocus();
  }, [clearFocus]);

  useRegisterShortcuts({
    shortcuts: {
      j: () => {
        focusNext();
        const state = useBulkSelectionStore.getState();
        if (state.focusedTaskId) {
          navigate({ to: ".", search: { taskId: state.focusedTaskId } });
        }
      },
      k: () => {
        focusPrevious();
        const state = useBulkSelectionStore.getState();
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
      activationConstraint: { distance: 8 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: 250,
        tolerance: 10,
      },
    }),
    useSensor(KeyboardSensor),
  );

  const dropAnimation: DropAnimation = {
    sideEffects: defaultDropAnimationSideEffects({
      styles: {
        active: {
          opacity: "0.8",
        },
      },
    }),
    duration: 300,
    easing: "cubic-bezier(0.25, 0.46, 0.45, 0.94)",
  };

  // Drag handlers must see the freshest board state: drag-over mutates the
  // store several times per second, and the `project` prop from the previous
  // render can lag behind it (fast drops would then act on stale data).
  const latestProject = () => {
    const stored = useProjectStore.getState().project;
    return stored && stored.id === project?.id ? stored : project;
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(event.active.id);
    // Snapshot pre-drag state: drag-end diffs against it to find what changed,
    // and a cancelled drag restores it (drag-over mutates the board live).
    dragSnapshotRef.current = latestProject() ?? null;
    dragOriginRef.current = new Map(
      (dragSnapshotRef.current?.columns ?? [])
        .flatMap((col) => col.tasks)
        .map((t) => [t.id, { status: t.status, position: t.position }]),
    );
  };

  const restoreDragSnapshot = () => {
    if (dragSnapshotRef.current) {
      setProject(dragSnapshotRef.current);
    }
    dragSnapshotRef.current = null;
    dragOriginRef.current = null;
  };

  // Re-parent the dragged task while hovering another column so dnd-kit's
  // sortable context can show the real drop position (gap) in that column.
  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event;
    const currentProject = latestProject();
    if (!over || !currentProject?.columns) {
      setOverColumnId(null);
      return;
    }

    const activeId = active.id.toString();
    const overId = over.id.toString();

    const sourceColumn = currentProject.columns.find((col) =>
      col.tasks.some((task) => task.id === activeId),
    );
    const destinationColumn = currentProject.columns.find(
      (col) =>
        col.id === overId || col.tasks.some((task) => task.id === overId),
    );

    setOverColumnId(destinationColumn?.id ?? null);

    if (
      !sourceColumn ||
      !destinationColumn ||
      sourceColumn.id === destinationColumn.id
    ) {
      return;
    }

    const updatedProject = produce(currentProject, (draft) => {
      const source = draft.columns?.find((col) => col.id === sourceColumn.id);
      const destination = draft.columns?.find(
        (col) => col.id === destinationColumn.id,
      );
      if (!source || !destination) return;

      const taskIndex = source.tasks.findIndex((t) => t.id === activeId);
      if (taskIndex === -1) return;

      const [task] = source.tasks.splice(taskIndex, 1);
      task.status = destination.id;

      const overIndex = destination.tasks.findIndex((t) => t.id === overId);
      destination.tasks.splice(
        overIndex >= 0 ? overIndex : destination.tasks.length,
        0,
        task,
      );
    });

    setProject(updatedProject);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);
    setOverColumnId(null);

    const currentProject = latestProject();
    if (!over || !currentProject?.columns) {
      // Dropped outside any droppable — undo what drag-over moved around.
      restoreDragSnapshot();
      return;
    }

    const activeId = active.id.toString();
    const overId = over.id.toString();

    const origin = dragOriginRef.current;
    dragOriginRef.current = null;
    dragSnapshotRef.current = null;
    const originStatus = origin?.get(activeId)?.status;

    const updatedProject = produce(currentProject, (draft) => {
      const sourceColumn = draft?.columns?.find((col) =>
        col.tasks.some((task) => task.id === activeId),
      );
      const destinationColumn = draft?.columns?.find(
        (col) =>
          col.id === overId || col.tasks.some((task) => task.id === overId),
      );

      if (!sourceColumn || !destinationColumn) return;

      if (sourceColumn.id === destinationColumn.id && disableDragDrop) return;

      if (sourceColumn.id !== destinationColumn.id) {
        // Drop landed before drag-over re-parented the task (fast drop):
        // move it into the destination at the hovered spot now.
        const sourceTaskIndex = sourceColumn.tasks.findIndex(
          (task) => task.id === activeId,
        );
        const task = sourceColumn.tasks[sourceTaskIndex];
        sourceColumn.tasks = sourceColumn.tasks.filter(
          (t) => t.id !== activeId,
        );
        task.status = destinationColumn.id;
        const overIndex = destinationColumn.tasks.findIndex(
          (t) => t.id === overId,
        );
        destinationColumn.tasks.splice(
          overIndex >= 0 ? overIndex : destinationColumn.tasks.length,
          0,
          task,
        );
      } else if (overId !== sourceColumn.id && overId !== activeId) {
        // Dropped on a task in the current column: reorder to the final
        // hovered slot with arrayMove semantics — the same formula the
        // sortable preview uses, so drop always matches the preview. This
        // also covers cards that entered from another column and kept
        // moving after drag-over placed them. Dropping on the column body
        // or on the card itself keeps the previewed position as-is.
        const sourceTaskIndex = sourceColumn.tasks.findIndex(
          (task) => task.id === activeId,
        );
        const task = sourceColumn.tasks[sourceTaskIndex];
        sourceColumn.tasks = sourceColumn.tasks.filter(
          (t) => t.id !== activeId,
        );

        let destinationIndex = destinationColumn.tasks.findIndex(
          (t) => t.id === overId,
        );
        if (destinationIndex === -1) {
          destinationIndex = sourceTaskIndex;
        } else if (sourceTaskIndex <= destinationIndex) {
          destinationIndex += 1;
        }
        destinationColumn.tasks.splice(destinationIndex, 0, task);
      }

      // Renumber only the columns this drag touched.
      for (const col of draft.columns ?? []) {
        if (
          col.id === sourceColumn.id ||
          col.id === destinationColumn.id ||
          col.id === originStatus
        ) {
          col.tasks.forEach((t, index) => {
            t.position = index;
          });
        }
      }
    });

    // Persist only tasks whose status/position changed since drag start — one
    // batched request set instead of a PUT + refetch per task in both columns.
    const changedTasks: Task[] = [];
    for (const col of updatedProject.columns ?? []) {
      for (const t of col.tasks) {
        const original = origin?.get(t.id);
        if (
          !original ||
          original.status !== t.status ||
          original.position !== t.position
        ) {
          changedTasks.push({ ...t });
        }
      }
    }

    if (changedTasks.length > 0) {
      syncTaskPositions(changedTasks);
    }

    setProject(updatedProject);
  };

  const { data: workflowData } = useGetProjectWorkflow(project?.id || "");

  const activeTask =
    activeId && project?.columns
      ? project.columns
          .flatMap((col) => col.tasks)
          .find((task) => task.id === activeId)
      : null;

  const statusPositionsForActiveTask = useMemo(() => {
    if (!activeTask || !workflowData?.statuses) return null;
    const taskType = activeTask.type || "task";
    const statusesForType = (
      workflowData.statuses as Array<{
        type: string;
        name: string;
        position: number;
      }>
    ).filter((s) => s.type === taskType);
    if (statusesForType.length === 0) return null;

    const map = new Map<string, number>();
    for (const s of statusesForType) {
      map.set(s.name.trim().toLowerCase(), s.position);
    }
    return map;
  }, [activeTask, workflowData]);

  const displayedColumns = useMemo(() => {
    if (!project?.columns) return [];
    if (!statusPositionsForActiveTask) return project.columns;

    const filtered = project.columns.filter((col) =>
      statusPositionsForActiveTask.has(col.name.trim().toLowerCase()),
    );

    if (filtered.length > 0) {
      return [...filtered].sort((a, b) => {
        const posA =
          statusPositionsForActiveTask.get(a.name.trim().toLowerCase()) ?? 0;
        const posB =
          statusPositionsForActiveTask.get(b.name.trim().toLowerCase()) ?? 0;
        return posA - posB;
      });
    }

    return project.columns;
  }, [project?.columns, statusPositionsForActiveTask]);

  if (!project || !project?.columns) {
    return (
      <div className="flex h-full w-full flex-col bg-linear-to-b from-muted/25 to-background">
        <header className="mb-6 mt-6 space-y-6 shrink-0 px-6">
          <div className="flex items-center justify-between">
            <div className="w-48 h-8 bg-muted/50 rounded-md animate-pulse" />
          </div>
        </header>

        <div className="relative min-h-0 flex-1">
          <div className="flex h-full flex-1 gap-4 overflow-x-auto px-4 pb-4 md:px-5">
            {[...Array(4)].map((_, i) => (
              <div
                key={`kanban-column-skeleton-${
                  // biome-ignore lint/suspicious/noArrayIndexKey: It's a skeleton
                  i
                }`}
                className="h-full min-w-80 w-full flex-1 rounded-xl border border-border/70 bg-card"
              >
                <div className="px-4 py-3 flex items-center justify-between">
                  <div className="w-24 h-5 bg-muted/50 rounded animate-pulse" />
                  <div className="w-8 h-5 bg-muted/50 rounded animate-pulse" />
                </div>

                <div className="px-2 pb-4 flex flex-col gap-3 flex-1">
                  {[...Array(3)].map((_, j) => (
                    <div
                      key={`kanban-task-skeleton-${
                        // biome-ignore lint/suspicious/noArrayIndexKey: It's a skeleton
                        j
                      }`}
                      className="p-4 bg-card rounded-lg border border-border/50 animate-pulse"
                    >
                      <div className="space-y-3">
                        <div className="w-2/3 h-4 bg-muted/70 rounded" />
                        <div className="w-1/2 h-3 bg-muted/70 rounded" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={() => {
        setActiveId(null);
        setOverColumnId(null);
        restoreDragSnapshot();
      }}
    >
      <div className="flex h-full w-full flex-col bg-linear-to-b from-muted/20 to-background">
        <div className="min-h-0 flex-1 overflow-x-auto [-webkit-overflow-scrolling:touch]">
          <div className="flex h-full min-w-max gap-4 px-4 py-4 transition-all duration-200 ease-out md:px-5">
            {displayedColumns.map((column) => (
              <div
                key={column.id}
                className="h-full max-w-96 min-w-80 shrink-0 flex-1"
              >
                <Column
                  column={column}
                  isDragOver={overColumnId === column.id}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
      <DragOverlay dropAnimation={dropAnimation}>
        {activeTask ? (
          <div className="transform rotate-1 scale-[1.03] shadow-lg">
            <div className="ring-2 ring-ring/35 rounded-lg">
              <TaskCard task={activeTask} />
            </div>
          </div>
        ) : null}
      </DragOverlay>

      <BulkToolbar />
    </DndContext>
  );
}

export default KanbanBoard;
