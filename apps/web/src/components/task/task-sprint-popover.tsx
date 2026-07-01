import { Check } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useUpdateTaskSprint } from "@/hooks/mutations/task/use-update-task-sprint";
import { useGetSprints } from "@/hooks/queries/sprint/use-get-sprints";
import { toast } from "@/lib/toast";
import type Task from "@/types/task";

type TaskSprintPopoverProps = {
  task: Task;
  children: React.ReactNode;
};

export default function TaskSprintPopover({
  task,
  children,
}: TaskSprintPopoverProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { data: sprints = [] } = useGetSprints(
    task.projectId,
    "planned,active",
  );
  const { mutateAsync: updateTaskSprint } = useUpdateTaskSprint();

  // Filter out completed sprints, sort by createdAt descending (BR-07)
  const sprintOptions = useMemo(() => {
    const activeAndPlanned = sprints
      .filter((sprint) => sprint.status !== "completed")
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );

    return [
      {
        value: null,
        label: t("tasks:sprint.noSprint", { defaultValue: "No sprint" }),
      },
      ...activeAndPlanned.map((sprint) => ({
        value: sprint.id,
        label: sprint.name,
      })),
    ];
  }, [sprints, t]);

  const handleSprintChange = useCallback(
    async (sprintId: string | null) => {
      try {
        await updateTaskSprint({
          id: task.id,
          sprintId,
        });
        setOpen(false);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : t("tasks:popover.sprint.updateError", {
                defaultValue: "Failed to update sprint",
              }),
        );
      }
    },
    [t, task.id, updateTaskSprint],
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-56 p-0" align="start">
        <div className="max-h-60 overflow-y-auto">
          {sprintOptions.map((opt) => (
            <Button
              key={opt.value ?? "no-sprint"}
              variant="ghost"
              size="sm"
              className="w-full justify-start gap-2 h-8 px-2 rounded-none first:rounded-t-md last:rounded-b-md"
              onClick={() => handleSprintChange(opt.value)}
            >
              <span className="text-sm truncate flex-1 text-left">
                {opt.label}
              </span>
              {(task.sprintId === opt.value ||
                (!task.sprintId && opt.value === null)) && (
                <Check className="ml-auto h-4 w-4 shrink-0" />
              )}
            </Button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
