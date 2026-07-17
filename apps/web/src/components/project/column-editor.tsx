import {
  closestCorners,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  type DropAnimation,
  defaultDropAnimationSideEffects,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CheckCircle2, Circle, GripVertical, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type getColumns from "@/fetchers/column/get-columns";
import { useCreateColumn } from "@/hooks/mutations/column/use-create-column";
import { useDeleteColumn } from "@/hooks/mutations/column/use-delete-column";
import { useReorderColumns } from "@/hooks/mutations/column/use-reorder-columns";
import { useUpdateColumn } from "@/hooks/mutations/column/use-update-column";
import { useGetColumns } from "@/hooks/queries/column/use-get-columns";
import { toast } from "@/lib/toast";

type ColumnEditorProps = {
  projectId: string;
};

type ProjectColumn = Awaited<ReturnType<typeof getColumns>>[number];

type SortableColumnRowProps = {
  column: ProjectColumn;
  disabled: boolean;
  onDelete: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onToggleFinal: (id: string, isFinal: boolean) => void;
};

function SortableColumnRow({
  column,
  disabled,
  onDelete,
  onRename,
  onToggleFinal,
}: SortableColumnRowProps) {
  const { t } = useTranslation();
  const {
    attributes,
    isDragging,
    listeners,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id: column.id, disabled });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      className={`flex items-center gap-2 p-2 border border-border rounded-md bg-sidebar transition-[transform,opacity,background-color] ${
        isDragging
          ? "z-10 opacity-40"
          : "hover:bg-sidebar-accent/50 opacity-100"
      }`}
    >
      <button
        type="button"
        aria-label={`Reorder ${column.name}`}
        className="touch-none cursor-grab text-muted-foreground active:cursor-grabbing disabled:cursor-wait"
        disabled={disabled}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="w-4 h-4 shrink-0" />
      </button>
      <Input
        defaultValue={column.name}
        className="h-8 text-sm flex-1"
        onBlur={(e) => {
          if (e.target.value !== column.name) {
            onRename(column.id, e.target.value);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
      />
      <div className="flex items-center gap-1.5 shrink-0">
        <div
          className="flex items-center gap-2"
          title={t("settings:columnEditor.doneColumnTooltip")}
        >
          {column.isFinal ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-muted-foreground" />
          ) : (
            <Circle className="w-3.5 h-3.5 text-muted-foreground" />
          )}
          <span className="text-xs text-muted-foreground whitespace-nowrap">
            {t("settings:columnEditor.doneColumn")}
          </span>
          <Switch
            checked={column.isFinal}
            onCheckedChange={(checked) => onToggleFinal(column.id, checked)}
            aria-label={t("settings:columnEditor.markDoneAria", {
              name: column.name,
            })}
            className="scale-75"
          />
          <span className="text-[11px] text-muted-foreground w-8">
            {column.isFinal
              ? t("settings:columnEditor.on")
              : t("settings:columnEditor.off")}
          </span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
          onClick={() => onDelete(column.id)}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </Button>
      </div>
    </div>
  );
}

export default function ColumnEditor({ projectId }: ColumnEditorProps) {
  const { t } = useTranslation();
  const { data: columns, isLoading } = useGetColumns(projectId);
  const { mutateAsync: createColumn, isPending: isCreating } =
    useCreateColumn();
  const { mutateAsync: updateColumn } = useUpdateColumn();
  const { mutateAsync: deleteColumn } = useDeleteColumn();
  const { mutateAsync: reorderColumns, isPending: isReordering } =
    useReorderColumns();
  const [newColumnName, setNewColumnName] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [orderedColumns, setOrderedColumns] = useState<ProjectColumn[]>([]);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 10 },
    }),
    useSensor(KeyboardSensor),
  );

  const dropAnimation: DropAnimation = {
    sideEffects: defaultDropAnimationSideEffects({
      styles: { active: { opacity: "0.8" } },
    }),
    duration: 300,
    easing: "cubic-bezier(0.25, 0.46, 0.45, 0.94)",
  };

  useEffect(() => {
    if (activeId === null && !isReordering) {
      setOrderedColumns(columns ?? []);
    }
  }, [activeId, columns, isReordering]);

  const handleCreate = async () => {
    const name = newColumnName.trim();
    if (!name || isCreating) return;
    setNewColumnName("");
    try {
      await createColumn({
        projectId,
        data: { name },
      });
      toast.success(t("settings:columnEditor.toastCreated"));
    } catch (error) {
      setNewColumnName(name);
      toast.error(
        error instanceof Error
          ? error.message
          : t("settings:columnEditor.toastCreateError"),
      );
    }
  };

  const handleRename = async (id: string, name: string) => {
    try {
      await updateColumn({ id, projectId, data: { name } });
      toast.success(t("settings:columnEditor.toastRenamed"));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("settings:columnEditor.toastRenameError"),
      );
    }
  };

  const handleToggleFinal = async (id: string, isFinal: boolean) => {
    try {
      await updateColumn({ id, projectId, data: { isFinal } });
      toast.success(
        isFinal
          ? t("settings:columnEditor.toastFinalOn")
          : t("settings:columnEditor.toastFinalOff"),
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("settings:columnEditor.toastUpdateError"),
      );
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteColumn({ id, projectId });
      toast.success(t("settings:columnEditor.toastDeleted"));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("settings:columnEditor.toastDeleteError"),
      );
    }
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(event.active.id.toString());
  };

  const handleDragEnd = async ({ active, over }: DragEndEvent) => {
    setActiveId(null);
    if (!over || active.id === over.id) return;

    const oldIndex = orderedColumns.findIndex((col) => col.id === active.id);
    const newIndex = orderedColumns.findIndex((col) => col.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;

    const reordered = arrayMove(orderedColumns, oldIndex, newIndex);
    setOrderedColumns(reordered);

    const updates = reordered.map((col, position) => ({
      id: col.id,
      position,
    }));

    try {
      await reorderColumns({ projectId, columns: updates });
    } catch (error) {
      setOrderedColumns(columns ?? []);
      toast.error(
        error instanceof Error
          ? error.message
          : t("settings:columnEditor.toastUpdateError"),
      );
    }
  };

  if (isLoading) {
    return (
      <div className="text-sm text-muted-foreground">
        {t("settings:columnEditor.loading")}
      </div>
    );
  }

  const activeColumn = orderedColumns.find((col) => col.id === activeId);

  return (
    <div className="space-y-3">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragCancel={() => setActiveId(null)}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={orderedColumns.map((column) => column.id)}
          strategy={verticalListSortingStrategy}
        >
          <div className="space-y-1">
            {orderedColumns.map((column) => (
              <SortableColumnRow
                key={column.id}
                column={column}
                disabled={isReordering}
                onDelete={handleDelete}
                onRename={handleRename}
                onToggleFinal={handleToggleFinal}
              />
            ))}
          </div>
        </SortableContext>

        <DragOverlay dropAnimation={dropAnimation}>
          {activeColumn ? (
            <div className="flex items-center gap-2 rounded-md border border-border bg-sidebar p-2 shadow-lg ring-2 ring-ring/35 rotate-1 scale-[1.02]">
              <GripVertical className="size-4 text-muted-foreground" />
              <span className="h-8 flex-1 content-center px-3 text-sm">
                {activeColumn.name}
              </span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      <div className="flex items-center gap-2">
        <Input
          placeholder={t("settings:columnEditor.newColumnPlaceholder")}
          value={newColumnName}
          onChange={(e) => setNewColumnName(e.target.value)}
          className="h-8 text-sm flex-1"
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              handleCreate();
            }
          }}
        />
        <Button
          variant="outline"
          size="sm"
          onClick={handleCreate}
          disabled={!newColumnName.trim()}
          className="h-8 gap-1"
        >
          <Plus className="w-3.5 h-3.5" />
          {t("settings:columnEditor.add")}
        </Button>
      </div>
    </div>
  );
}
