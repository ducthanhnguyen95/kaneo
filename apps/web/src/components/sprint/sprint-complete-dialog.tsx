import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import useCompleteSprint from "@/hooks/mutations/sprint/use-complete-sprint";
import { toast } from "@/lib/toast";
import type Sprint from "@/types/sprint";
import type Task from "@/types/task";

export type SprintCompleteDialogProps = {
  open: boolean;
  onClose: () => void;
  projectId: string;
  workspaceId: string;
  sprint: Sprint | null;
  incompleteTasks: Task[];
  allSprints: Sprint[];
  projectSlug?: string;
};

export default function SprintCompleteDialog({
  open,
  onClose,
  projectId,
  workspaceId,
  sprint,
  incompleteTasks,
  allSprints,
  projectSlug,
}: SprintCompleteDialogProps) {
  const { mutateAsync: completeSprint, isPending } =
    useCompleteSprint(projectId);
  const [destination, setDestination] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDestination("");
      setError(null);
    }
  }, [open]);

  const otherSprints = allSprints.filter(
    (s) => s.id !== sprint?.id && s.status !== "completed",
  );

  const handleComplete = async () => {
    if (!sprint) return;
    if (!destination) {
      setError("Please select a destination to move incomplete issues.");
      return;
    }

    try {
      await completeSprint({
        id: sprint.id,
        destinationSprintId: destination === "backlog" ? null : destination,
      });
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to complete sprint",
      );
    }
  };

  const getSelectedLabel = () => {
    if (destination === "backlog") return "Backlog";
    const found = otherSprints.find((s) => s.id === destination);
    return found ? found.name : "";
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-md" showCloseButton={false}>
        <DialogHeader className="min-w-0">
          <DialogTitle
            className="truncate block"
            title={`Complete ${sprint?.name}`}
          >
            Complete {sprint?.name}
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-4 px-6 pb-4">
          <div className="text-sm text-muted-foreground space-y-2">
            <p>
              This sprint contains {incompleteTasks.length} incomplete issues.
              Select where you want to move them:
            </p>
            <div className="flex flex-wrap gap-1 text-sm max-h-24 overflow-y-auto bg-muted/20 p-2 rounded-md border border-border/50">
              {incompleteTasks.map((task, index) => (
                <span key={task.id} className="inline-flex items-center">
                  <a
                    href={`/dashboard/workspace/${workspaceId}/project/${projectId}/task/${task.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    {projectSlug
                      ? `${projectSlug}-${task.number}`
                      : task.number}
                  </a>
                  {index < incompleteTasks.length - 1 && (
                    <span className="mr-1 text-muted-foreground">,</span>
                  )}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="move-to-select">
              Move to <span className="text-destructive">*</span>
            </Label>
            <Select
              value={destination}
              onValueChange={(val) => {
                setDestination(val);
                if (error) setError(null);
              }}
            >
              <SelectTrigger
                id="move-to-select"
                aria-invalid={error ? true : undefined}
              >
                <SelectValue placeholder="Select a sprint or Backlog">
                  {getSelectedLabel()}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="backlog">Backlog</SelectItem>
                {otherSprints.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {error && <p className="text-xs text-destructive">{error}</p>}
          </div>
        </div>

        <DialogFooter className="px-6 pb-6 pt-2">
          <Button variant="ghost" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button onClick={handleComplete} disabled={isPending}>
            OK
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
