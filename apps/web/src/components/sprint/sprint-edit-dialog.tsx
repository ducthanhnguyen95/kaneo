import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import useUpdateSprint from "@/hooks/mutations/sprint/use-update-sprint";
import { cn } from "@/lib/cn";
import { toast } from "@/lib/toast";
import type Sprint from "@/types/sprint";

type SprintEditDialogProps = {
  open: boolean;
  onClose: () => void;
  projectId: string;
  sprint: Sprint | null;
};

// BR-04 data constraints.
const NAME_MAX_LENGTH = 255;
const GOAL_MAX_LENGTH = 500;

// BR-05 fixed-duration presets (in weeks) plus a free-form "custom" option.
type Duration = "1" | "2" | "3" | "4" | "custom";

function toDateInput(value: string | null | undefined) {
  if (!value) return "";
  return value.slice(0, 10);
}

// BR-05: End Date = Start Date + (weeks * 7).
function addWeeks(startDate: string, weeks: number) {
  const date = new Date(`${startDate}T00:00:00`);
  date.setDate(date.getDate() + weeks * 7);
  return date.toISOString().split("T")[0];
}

export default function SprintEditDialog({
  open,
  onClose,
  projectId,
  sprint,
}: SprintEditDialogProps) {
  const { t } = useTranslation();
  const { mutateAsync: updateSprint, isPending } = useUpdateSprint(projectId);

  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [duration, setDuration] = useState<Duration>("custom");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !sprint) return;
    setName(sprint.name);
    setGoal(sprint.goal ?? "");
    setStartDate(toDateInput(sprint.startDate));
    setEndDate(toDateInput(sprint.endDate));
    // UI Rules 6.1: Duration defaults to "Custom".
    setDuration("custom");
    setNameError(null);
  }, [open, sprint]);

  const isCustomDuration = duration === "custom";

  const handleDurationChange = (next: Duration) => {
    setDuration(next);
    if (next !== "custom" && startDate) {
      setEndDate(addWeeks(startDate, Number(next)));
    }
  };

  const handleStartDateChange = (value: string) => {
    setStartDate(value);
    if (!isCustomDuration && value) {
      setEndDate(addWeeks(value, Number(duration)));
    }
  };

  const handleSubmit = async () => {
    if (!sprint) return;

    const trimmedName = name.trim();
    // BR-04 / AC-04: block save on empty name, show inline error.
    if (!trimmedName) {
      setNameError(t("tasks:sprint.errors.nameRequired"));
      return;
    }
    if (startDate && endDate && endDate < startDate) {
      toast.error(t("tasks:sprint.errors.endBeforeStart"));
      return;
    }

    try {
      await updateSprint({
        id: sprint.id,
        name: trimmedName,
        goal: goal.trim() || null,
        startDate: startDate || null,
        endDate: endDate || null,
      });
      toast.success(t("tasks:sprint.toast.updated"));
      onClose();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("tasks:sprint.errors.generic"),
      );
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{t("tasks:sprint.editTitle")}</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-4 px-6 pb-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sprint-name">
              {t("tasks:sprint.fields.name")}{" "}
              <span className="text-destructive">*</span>
            </Label>
            <Input
              id="sprint-name"
              value={name}
              maxLength={NAME_MAX_LENGTH}
              aria-invalid={nameError ? true : undefined}
              onChange={(e) => {
                setName(e.target.value);
                if (nameError) setNameError(null);
              }}
              autoFocus
            />
            {nameError && (
              <p className={cn("text-xs text-destructive")}>{nameError}</p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sprint-duration">
              {t("tasks:sprint.fields.duration")}
            </Label>
            <Select
              value={duration}
              onValueChange={(value) => {
                if (value) handleDurationChange(value as Duration);
              }}
            >
              <SelectTrigger id="sprint-duration">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1">
                  {t("tasks:sprint.duration.weeks", { count: 1 })}
                </SelectItem>
                <SelectItem value="2">
                  {t("tasks:sprint.duration.weeks", { count: 2 })}
                </SelectItem>
                <SelectItem value="3">
                  {t("tasks:sprint.duration.weeks", { count: 3 })}
                </SelectItem>
                <SelectItem value="4">
                  {t("tasks:sprint.duration.weeks", { count: 4 })}
                </SelectItem>
                <SelectItem value="custom">
                  {t("tasks:sprint.duration.custom")}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sprint-start">
                {t("tasks:sprint.fields.startDate")}
              </Label>
              <Input
                id="sprint-start"
                type="date"
                value={startDate}
                onChange={(e) => handleStartDateChange(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sprint-end">
                {t("tasks:sprint.fields.endDate")}
              </Label>
              <Input
                id="sprint-end"
                type="date"
                value={endDate}
                min={startDate || undefined}
                disabled={!isCustomDuration}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sprint-goal">{t("tasks:sprint.fields.goal")}</Label>
            <Textarea
              id="sprint-goal"
              value={goal}
              maxLength={GOAL_MAX_LENGTH}
              onChange={(e) => setGoal(e.target.value)}
              placeholder={t("tasks:sprint.fields.goalPlaceholder")}
              rows={3}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            {t("tasks:sprint.actions.cancel")}
          </Button>
          <Button size="sm" onClick={handleSubmit} disabled={isPending}>
            {t("tasks:sprint.actions.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
