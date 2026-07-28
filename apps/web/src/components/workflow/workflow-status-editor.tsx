import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/lib/toast";
import {
  type DeletionConflictItem,
  StatusDeletionConflictsModal,
} from "./status-deletion-conflicts-modal";

export type WorkflowStatusItem = {
  id?: string;
  name: string;
  category: string;
  position: number;
};

interface WorkflowStatusEditorProps {
  type: string;
  typeLabel: string;
  initialStatuses: WorkflowStatusItem[];
  readOnly?: boolean;
  onSave: (
    statuses: WorkflowStatusItem[],
    statusMappings?: Array<{ fromStatusId: string; toStatusId: string }>,
  ) => Promise<void>;
}

function getCategoryFromName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "_");
}

function toTitleCase(str: string): string {
  return str
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function isTodoCategory(category: string): boolean {
  const norm = category
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
  return norm === "todo" || norm === "backlog" || norm === "planned";
}

interface SortableStatusItemProps {
  id: string;
  status: WorkflowStatusItem;
  index: number;
  readOnly: boolean;
  onNameChange: (index: number, name: string) => void;
  onDelete: (index: number) => void;
}

function SortableStatusItem({
  id,
  status,
  index,
  readOnly,
  onNameChange,
  onDelete,
}: SortableStatusItemProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex items-center gap-2 rounded-lg border bg-card p-2 text-card-foreground shadow-xs ${
        isDragging ? "opacity-50 border-primary" : ""
      }`}
    >
      {!readOnly && (
        <button
          type="button"
          {...attributes}
          {...listeners}
          className="h-8 w-8 flex items-center justify-center text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing"
        >
          <GripVertical className="h-4 w-4" />
        </button>
      )}

      <div className="flex-1 min-w-0">
        <Input
          value={status.name}
          disabled={readOnly}
          placeholder="Status name (e.g. Backlog, Testing)"
          onChange={(e) => onNameChange(index, e.target.value)}
          className="h-8 text-xs font-medium"
        />
      </div>

      {!readOnly && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-muted-foreground hover:text-destructive"
          onClick={() => onDelete(index)}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}

export function WorkflowStatusEditor({
  type: _type,
  typeLabel,
  initialStatuses,
  readOnly = false,
  onSave,
}: WorkflowStatusEditorProps) {
  const [statuses, setStatuses] = useState<WorkflowStatusItem[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [deletionConflicts, setDeletionConflicts] = useState<
    DeletionConflictItem[]
  >([]);
  const [isDeletionConflictsOpen, setIsDeletionConflictsOpen] = useState(false);

  const initialStatusesStr = JSON.stringify(initialStatuses);

  // biome-ignore lint/correctness/useExhaustiveDependencies: initialStatuses changes reference on render, so we depend on JSON stringified value
  useEffect(() => {
    const sorted = [...initialStatuses]
      .sort((a, b) => a.position - b.position)
      .map((s, idx) => ({
        ...s,
        id: s.id || `status-${idx}-${Date.now()}`,
      }));
    setStatuses(sorted);
  }, [initialStatusesStr]);

  const handleNameChange = (index: number, name: string) => {
    setStatuses((prev) => {
      const updated = [...prev];
      const capitalized = toTitleCase(name);
      const category = getCategoryFromName(capitalized);
      updated[index] = { ...updated[index], name: capitalized, category };
      return updated;
    });
  };

  const handleAddStatus = () => {
    setStatuses((prev) => [
      ...prev,
      {
        id: `status-new-${Date.now()}-${prev.length}`,
        name: "",
        category: "todo",
        position: prev.length,
      },
    ]);
  };

  const handleDeleteStatus = (index: number) => {
    if (statuses.length <= 1) {
      toast.error("Validation Error", {
        description: "An issue type must have at least 1 status.",
      });
      return;
    }

    const remaining = statuses.filter((_, i) => i !== index);
    const hasTodo = remaining.some((s) => isTodoCategory(s.category));
    if (!hasTodo) {
      toast.error("Validation Error", {
        description:
          "An issue type must have at least 1 status in the 'To Do' category.",
      });
      return;
    }

    setStatuses(remaining.map((st, idx) => ({ ...st, position: idx })));
  };

  const handleSave = async (
    statusMappings?: Array<{ fromStatusId: string; toStatusId: string }>,
  ) => {
    if (readOnly) return;

    // Validate
    const hasTodo = statuses.some((s) => isTodoCategory(s.category));
    if (!hasTodo) {
      toast.error("Validation Error", {
        description:
          "An issue type must have at least 1 status in the 'To Do' category.",
      });
      return;
    }

    const namesSet = new Set<string>();
    for (const s of statuses) {
      const trimmed = s.name.replace(/\s+/g, "").toLowerCase();
      if (!trimmed) {
        toast.error("Validation Error", {
          description: "Status name cannot be empty.",
        });
        return;
      }
      if (namesSet.has(trimmed)) {
        toast.error("Validation Error", {
          description: `Duplicate status name '${s.name}' is not allowed.`,
        });
        return;
      }
      namesSet.add(trimmed);
    }

    setIsSaving(true);
    try {
      await onSave(
        statuses.map((st, idx) => ({
          ...st,
          name: st.name.trim(),
          position: idx,
        })),
        statusMappings,
      );
      toast.success("Success", {
        description: `Workflow statuses for ${typeLabel} updated successfully.`,
      });
      setIsDeletionConflictsOpen(false);
    } catch (err: unknown) {
      const errorObj = err as {
        status?: number;
        data?: { error?: string; conflicts?: DeletionConflictItem[] };
        message?: string;
      };
      if (
        errorObj.status === 409 &&
        errorObj.data?.error === "STATUS_DELETION_CONFLICTS_FOUND"
      ) {
        setDeletionConflicts(errorObj.data.conflicts ?? []);
        setIsDeletionConflictsOpen(true);
      } else {
        toast.error("Error updating workflow", {
          description:
            errorObj.message || "Failed to update workflow statuses.",
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    setStatuses((prev) => {
      const oldIndex = prev.findIndex((s) => s.id === active.id);
      const newIndex = prev.findIndex((s) => s.id === over.id);
      const newOrder = arrayMove(prev, oldIndex, newIndex);
      return newOrder.map((st, idx) => ({ ...st, position: idx }));
    });
  };

  // Compare to check for changes
  const checkHasChanges = () => {
    const sortedInitial = [...initialStatuses].sort(
      (a, b) => a.position - b.position,
    );
    if (statuses.length !== sortedInitial.length) return true;
    for (let i = 0; i < statuses.length; i++) {
      if (statuses[i].name.trim() !== sortedInitial[i].name.trim()) return true;
      if (statuses[i].category !== sortedInitial[i].category) return true;
      if (statuses[i].position !== sortedInitial[i].position) return true;
    }
    return false;
  };

  const hasChanges = checkHasChanges();

  return (
    <div className="space-y-4 pt-2">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[restrictToVerticalAxis]}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={statuses.map((s) => s.id ?? "")}
          strategy={verticalListSortingStrategy}
        >
          <div className="space-y-2">
            {statuses.map((status, index) => (
              <SortableStatusItem
                key={status.id}
                id={status.id ?? ""}
                status={status}
                index={index}
                readOnly={readOnly}
                onNameChange={handleNameChange}
                onDelete={handleDeleteStatus}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      {!readOnly && (
        <div className="flex items-center justify-between pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleAddStatus}
            className="gap-1.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Status
          </Button>

          <Button
            type="button"
            size="sm"
            disabled={!hasChanges || isSaving}
            onClick={() => handleSave()}
            className="text-xs"
          >
            {isSaving ? "Saving..." : "Save"}
          </Button>
        </div>
      )}

      <StatusDeletionConflictsModal
        open={isDeletionConflictsOpen}
        onOpenChange={setIsDeletionConflictsOpen}
        conflicts={deletionConflicts}
        availableStatuses={statuses}
        onResolve={async (mappings) => {
          await handleSave(mappings);
        }}
      />
    </div>
  );
}
