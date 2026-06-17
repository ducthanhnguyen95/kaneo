import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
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
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import useCreateLabel from "@/hooks/mutations/label/use-create-label";
import useDeleteLabel from "@/hooks/mutations/label/use-delete-label";
import useDeleteWorkspaceLabel from "@/hooks/mutations/label/use-delete-workspace-label";
import useUpdateLabel from "@/hooks/mutations/label/use-update-label";
import useGetLabelsByTask from "@/hooks/queries/label/use-get-labels-by-task";
import useGetLabelsByWorkspace from "@/hooks/queries/label/use-get-labels-by-workspace";
import { cn } from "@/lib/cn";
import { toast } from "@/lib/toast";
import type Task from "@/types/task";

const labelColors = [
  { value: "gray", key: "stone", color: "var(--color-stone-500)" },
  { value: "dark-gray", key: "slate", color: "var(--color-slate-500)" },
  { value: "purple", key: "lavender", color: "var(--color-violet-500)" },
  { value: "teal", key: "sage", color: "var(--color-emerald-600)" },
  { value: "green", key: "forest", color: "var(--color-green-600)" },
  { value: "yellow", key: "amber", color: "var(--color-amber-600)" },
  { value: "orange", key: "terracotta", color: "var(--color-orange-600)" },
  { value: "pink", key: "rose", color: "var(--color-rose-600)" },
  { value: "red", key: "crimson", color: "var(--color-red-600)" },
];

type LabelColor =
  | "gray"
  | "dark-gray"
  | "purple"
  | "teal"
  | "green"
  | "yellow"
  | "orange"
  | "pink"
  | "red";

type TaskLabelsPopoverProps = {
  task: Task;
  workspaceId: string;
  children: React.ReactNode;
  triggerNativeButton?: boolean;
};

type PopoverStep = "select" | "color" | "edit";

type EditingLabel = {
  id: string;
  name: string;
  color: LabelColor;
};

export default function TaskLabelsPopover({
  task,
  workspaceId,
  children,
  triggerNativeButton = true,
}: TaskLabelsPopoverProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<PopoverStep>("select");
  const [searchValue, setSearchValue] = useState("");
  const [selectedColor, setSelectedColor] = useState<LabelColor>("gray");
  const [newLabelName, setNewLabelName] = useState("");
  const [editingLabel, setEditingLabel] = useState<EditingLabel | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState<LabelColor>("gray");
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();

  const { mutateAsync: createLabel } = useCreateLabel();
  const { mutateAsync: deleteLabel } = useDeleteLabel();
  const { mutateAsync: updateLabel, isPending: isUpdatingLabel } =
    useUpdateLabel();
  const { mutateAsync: deleteWorkspaceLabel, isPending: isDeletingLabel } =
    useDeleteWorkspaceLabel(workspaceId);

  const { data: taskLabels = [] } = useGetLabelsByTask(task.id);
  const { data: workspaceLabels = [] } = useGetLabelsByWorkspace(workspaceId);

  const taskLabelNames = useMemo(
    () => taskLabels.map((label) => label.name),
    [taskLabels],
  );

  const filteredLabels = useMemo(() => {
    const searchFiltered = workspaceLabels.filter((label) =>
      label.name.toLowerCase().includes(searchValue.toLowerCase()),
    );

    const labelMap = new Map<string, (typeof workspaceLabels)[0]>();
    for (const label of searchFiltered) {
      const existing = labelMap.get(label.name);
      if (!existing || (label.taskId === null && existing.taskId !== null)) {
        labelMap.set(label.name, label);
      }
    }

    return Array.from(labelMap.values());
  }, [workspaceLabels, searchValue]);

  const isCreatingNewLabel = useMemo(
    () =>
      searchValue.trim() &&
      !workspaceLabels.some(
        (label) =>
          label.name.toLowerCase() === searchValue.trim().toLowerCase(),
      ),
    [workspaceLabels, searchValue],
  );

  const deleteAssignmentCount = useMemo(() => {
    if (!deleteTarget) return 0;
    return workspaceLabels.filter(
      (label) => label.name === deleteTarget.name && label.taskId,
    ).length;
  }, [deleteTarget, workspaceLabels]);

  useEffect(() => {
    if (open && step === "select" && searchInputRef.current) {
      setTimeout(() => searchInputRef.current?.focus(), 100);
    }
  }, [open, step]);

  const resetPopover = () => {
    setStep("select");
    setSearchValue("");
    setNewLabelName("");
    setSelectedColor("gray");
    setEditingLabel(null);
    setEditName("");
    setEditColor("gray");
  };

  const handleClose = () => {
    setOpen(false);
    setTimeout(resetPopover, 200);
  };

  const handleToggleLabel = async (labelId: string) => {
    try {
      const workspaceLabel = workspaceLabels.find((l) => l.id === labelId);
      if (!workspaceLabel) return;

      const isCurrentlyAssigned = taskLabelNames.includes(workspaceLabel.name);

      if (isCurrentlyAssigned) {
        // Remove label from task - find by name since IDs are different
        const taskLabel = taskLabels.find(
          (l) => l.name === workspaceLabel.name,
        );
        if (taskLabel?.id) {
          await deleteLabel({ id: taskLabel.id });
          toast.success(t("tasks:popover.labels.removeSuccess"));
        }
      } else {
        // Add label to task
        await createLabel({
          name: workspaceLabel.name,
          color: workspaceLabel.color as LabelColor,
          taskId: task.id,
          workspaceId,
        });
        toast.success(t("tasks:popover.labels.addSuccess"));
      }

      await queryClient.invalidateQueries({
        queryKey: ["tasks", task.projectId],
      });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("tasks:popover.labels.updateError"),
      );
    }
  };

  const handleCreateNewClick = () => {
    setNewLabelName(searchValue);
    setStep("color");
  };

  const handleColorSelect = async (color: LabelColor) => {
    setSelectedColor(color);

    // Create the label immediately
    if (!newLabelName.trim()) return;

    try {
      // First create the label in the workspace
      await createLabel({
        name: newLabelName.trim(),
        color: color,
        workspaceId,
      });

      // Then assign it to the task
      await createLabel({
        name: newLabelName.trim(),
        color: color,
        taskId: task.id,
        workspaceId,
      });

      await queryClient.invalidateQueries({
        queryKey: ["tasks", task.projectId],
      });

      toast.success(t("tasks:popover.labels.createSuccess"));
      handleClose();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("tasks:popover.labels.createError"),
      );
    }
  };

  const handleStartEdit = (label: {
    id: string;
    name: string;
    color: string;
  }) => {
    setEditingLabel({
      id: label.id,
      name: label.name,
      color: label.color as LabelColor,
    });
    setEditName(label.name);
    setEditColor(label.color as LabelColor);
    setStep("edit");
  };

  const handleSaveEdit = async () => {
    if (!editingLabel) return;

    const trimmedName = editName.trim();
    if (!trimmedName) {
      toast.error(t("tasks:popover.labels.nameRequired"));
      return;
    }

    try {
      await updateLabel({
        id: editingLabel.id,
        name: trimmedName,
        color: editColor,
      });

      await queryClient.invalidateQueries({
        queryKey: ["tasks", task.projectId],
      });
      await queryClient.invalidateQueries({
        queryKey: ["labels", task.id],
      });

      toast.success(t("tasks:popover.labels.updateSuccess"));
      setStep("select");
      setEditingLabel(null);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("tasks:popover.labels.updateError"),
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;

    try {
      await deleteWorkspaceLabel(deleteTarget.id);

      await queryClient.invalidateQueries({
        queryKey: ["tasks", task.projectId],
      });
      await queryClient.invalidateQueries({
        queryKey: ["labels", task.id],
      });

      toast.success(t("tasks:popover.labels.deleteSuccess"));
      setDeleteTarget(null);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("tasks:popover.labels.deleteError"),
      );
    }
  };

  const renderSelectStep = () => (
    <div className="w-auto">
      <div className="flex items-center gap-2 p-2 border-b border-border">
        <Search className="w-3 h-3 text-muted-foreground" />
        <Input
          ref={searchInputRef}
          value={searchValue}
          onChange={(e) => setSearchValue(e.target.value)}
          placeholder={t("tasks:popover.labels.searchPlaceholder")}
          className="border-none p-0 h-auto focus-visible:ring-0 shadow-none !bg-transparent"
        />
      </div>

      <div className="py-1">
        {filteredLabels.length === 0 && searchValue.length === 0 && (
          <span className="text-xs text-muted-foreground px-2">
            {t("tasks:popover.labels.empty")}
          </span>
        )}
        {filteredLabels.map((label) => (
          <div
            key={label.id}
            className="group w-full flex items-center gap-1 px-2 py-1.5 text-xs hover:bg-accent/50"
          >
            <button
              type="button"
              className="flex flex-1 min-w-0 items-center gap-2 text-left"
              onClick={() => handleToggleLabel(label.id)}
            >
              <div className="flex-shrink-0 w-3 flex justify-center">
                {taskLabelNames.includes(label.name) && (
                  <Check className="w-3 h-3" />
                )}
              </div>
              <span
                className="w-2 h-2 rounded-full flex-shrink-0"
                style={{
                  backgroundColor:
                    labelColors.find((c) => c.value === label.color)?.color ||
                    "var(--color-neutral-400)",
                }}
              />
              <span className="max-w-20 truncate">{label.name}</span>
            </button>
            <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
              <button
                type="button"
                aria-label={t("tasks:popover.labels.editLabel")}
                title={t("tasks:popover.labels.editLabel")}
                className="w-5 h-5 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent"
                onClick={() => handleStartEdit(label)}
              >
                <Pencil className="w-3 h-3" />
              </button>
              <button
                type="button"
                aria-label={t("tasks:popover.labels.deleteLabel")}
                title={t("tasks:popover.labels.deleteLabel")}
                className="w-5 h-5 flex items-center justify-center rounded text-muted-foreground hover:text-destructive hover:bg-accent"
                onClick={() =>
                  setDeleteTarget({ id: label.id, name: label.name })
                }
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>
        ))}

        {isCreatingNewLabel && filteredLabels.length > 0 && (
          <div className="border-t border-border my-1" />
        )}
        {isCreatingNewLabel && (
          <button
            type="button"
            className="w-full flex items-center gap-2 px-2 py-1.5 text-xs hover:bg-accent/50 text-left"
            onClick={handleCreateNewClick}
          >
            <div className="flex-shrink-0 w-3 flex justify-center">
              <Plus className="w-3 h-3" />
            </div>
            <span
              className="w-2 h-2 rounded-full flex-shrink-0"
              style={{
                backgroundColor:
                  labelColors.find((c) => c.value === selectedColor)?.color ||
                  "var(--color-neutral-400)",
              }}
            />
            <span className="truncate">
              {t("tasks:popover.labels.create", { name: searchValue })}
            </span>
          </button>
        )}
      </div>
    </div>
  );

  const renderColorStep = () => (
    <div className="w-auto">
      <div className="flex items-center justify-between p-2 border-b border-border">
        <span className="text-xs font-medium">
          {t("tasks:popover.labels.chooseColor")}
        </span>
        <button
          type="button"
          onClick={() => setStep("select")}
          className="w-4 h-4 flex items-center justify-center hover:bg-accent/50 rounded"
        >
          <X className="h-3 w-3" />
        </button>
      </div>

      <div className="py-1">
        {labelColors.map((color) => (
          <button
            key={color.value}
            type="button"
            className={cn(
              "w-full flex items-center gap-2 px-2 py-1.5 text-xs hover:bg-accent/50 text-left",
              selectedColor === color.value && "bg-accent/30",
            )}
            onClick={() => handleColorSelect(color.value as LabelColor)}
          >
            <span
              className="w-2 h-2 rounded-full flex-shrink-0"
              style={{ backgroundColor: color.color }}
            />
            <span className="truncate">
              {t(`tasks:popover.labels.colors.${color.key}`)}
            </span>
            {selectedColor === color.value && (
              <Check className="w-3 h-3 ml-auto" />
            )}
          </button>
        ))}
      </div>
    </div>
  );

  const renderEditStep = () => (
    <div className="w-auto">
      <div className="flex items-center gap-2 p-2 border-b border-border">
        <button
          type="button"
          onClick={() => {
            setStep("select");
            setEditingLabel(null);
          }}
          className="w-4 h-4 flex items-center justify-center hover:bg-accent/50 rounded"
        >
          <ArrowLeft className="h-3 w-3" />
        </button>
        <span className="text-xs font-medium">
          {t("tasks:popover.labels.editLabel")}
        </span>
      </div>

      <div className="p-2 space-y-2">
        <Input
          value={editName}
          onChange={(e) => setEditName(e.target.value)}
          placeholder={t("tasks:popover.labels.namePlaceholder")}
          className="h-7 text-xs"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleSaveEdit();
            }
          }}
        />
        <div className="grid grid-cols-3 gap-1">
          {labelColors.map((color) => (
            <button
              key={color.value}
              type="button"
              className={cn(
                "flex items-center gap-1.5 px-1.5 py-1 text-xs rounded hover:bg-accent/50 text-left",
                editColor === color.value && "bg-accent/40",
              )}
              onClick={() => setEditColor(color.value as LabelColor)}
            >
              <span
                className="w-2 h-2 rounded-full flex-shrink-0"
                style={{ backgroundColor: color.color }}
              />
              <span className="truncate">
                {t(`tasks:popover.labels.colors.${color.key}`)}
              </span>
            </button>
          ))}
        </div>
        <Button
          type="button"
          size="sm"
          className="w-full h-7 text-xs"
          disabled={isUpdatingLabel || !editName.trim()}
          onClick={handleSaveEdit}
        >
          {isUpdatingLabel
            ? t("common:actions.saving")
            : t("common:actions.save")}
        </Button>
      </div>
    </div>
  );

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild nativeButton={triggerNativeButton}>
          {children}
        </PopoverTrigger>
        <PopoverContent className="p-0" align="start">
          {step === "select" && renderSelectStep()}
          {step === "color" && renderColorStep()}
          {step === "edit" && renderEditStep()}
        </PopoverContent>
      </Popover>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("tasks:popover.labels.deleteTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteAssignmentCount > 0
                ? t("tasks:popover.labels.deleteDescription", {
                    name: deleteTarget?.name ?? "",
                    count: deleteAssignmentCount,
                  })
                : t("tasks:popover.labels.deleteDescriptionEmpty", {
                    name: deleteTarget?.name ?? "",
                  })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose>
              <Button variant="outline" size="sm">
                {t("common:actions.cancel")}
              </Button>
            </AlertDialogClose>
            <Button
              variant="destructive"
              size="sm"
              disabled={isDeletingLabel}
              onClick={handleConfirmDelete}
            >
              {isDeletingLabel
                ? t("common:actions.deleting")
                : t("common:actions.delete")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
