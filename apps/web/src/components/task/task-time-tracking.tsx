import { Clock, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import useUpdateTaskEstimatedTime from "@/hooks/mutations/task/use-update-task-estimated-time";
import useUpdateTaskProgress from "@/hooks/mutations/task/use-update-task-progress";
import useCreateTimeEntry from "@/hooks/mutations/time-entry/use-create-time-entry";
import useDeleteTimeEntry from "@/hooks/mutations/time-entry/use-delete-time-entry";
import useGetTask from "@/hooks/queries/task/use-get-task";
import useGetTimeEntriesByTaskId from "@/hooks/queries/time-entry/use-get-time-entries";
import { formatDateMedium } from "@/lib/format";
import { toast } from "@/lib/toast";

function formatDuration(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return "0m";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function getTimeEntryDisplayName(userName: string | null | undefined): string {
  const trimmed = userName?.trim();
  return trimmed || "User";
}

function getTimeEntryInitials(userName: string | null | undefined): string {
  const trimmed = userName?.trim();
  if (!trimmed) return "?";
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.charAt(0) ?? ""}${parts[parts.length - 1]?.charAt(0) ?? ""}`.toUpperCase();
  }
  return trimmed.charAt(0).toUpperCase();
}

type TaskTimeTrackingProps = {
  taskId: string;
};

export default function TaskTimeTracking({ taskId }: TaskTimeTrackingProps) {
  const { data: task } = useGetTask(taskId);
  const { data: timeEntries = [] } = useGetTimeEntriesByTaskId(taskId);

  const updateEstimatedTime = useUpdateTaskEstimatedTime(taskId);
  const updateProgress = useUpdateTaskProgress(taskId);
  const createTimeEntry = useCreateTimeEntry();
  const deleteTimeEntry = useDeleteTimeEntry(taskId);

  const [estimateOpen, setEstimateOpen] = useState(false);
  const [estimateInput, setEstimateInput] = useState("");

  const [progressOpen, setProgressOpen] = useState(false);
  const [progressInput, setProgressInput] = useState("");

  const [logDialogOpen, setLogDialogOpen] = useState(false);
  const [logHours, setLogHours] = useState("");
  const [logDate, setLogDate] = useState(
    () => new Date().toISOString().split("T")[0] ?? "",
  );
  const [logDescription, setLogDescription] = useState("");

  const totalLogged = timeEntries.reduce(
    (sum, e) => sum + (e.duration ?? 0),
    0,
  );
  const progress = task?.progress ?? 0;

  function handleSetEstimate() {
    const minutes = Math.round(Number.parseFloat(estimateInput) * 60);
    if (Number.isNaN(minutes) || minutes < 0) return;
    updateEstimatedTime.mutate(minutes || null, {
      onSuccess: () => {
        toast.success("Estimate updated");
        setEstimateOpen(false);
        setEstimateInput("");
      },
      onError: () => toast.error("Failed to update estimate"),
    });
  }

  function handleClearEstimate() {
    updateEstimatedTime.mutate(null, {
      onSuccess: () => {
        toast.success("Estimate cleared");
        setEstimateOpen(false);
      },
      onError: () => toast.error("Failed to clear estimate"),
    });
  }

  function handleSetProgress() {
    const val = Number.parseInt(progressInput, 10);
    if (Number.isNaN(val) || val < 0 || val > 100) return;
    updateProgress.mutate(val, {
      onSuccess: () => {
        toast.success("Progress updated");
        setProgressOpen(false);
        setProgressInput("");
      },
      onError: () => toast.error("Failed to update progress"),
    });
  }

  function handleLogTime() {
    const hours = Number.parseFloat(logHours);
    if (Number.isNaN(hours) || hours <= 0) return;
    const duration = Math.round(hours * 60);
    createTimeEntry.mutate(
      {
        taskId,
        startTime: new Date(logDate).toISOString(),
        duration,
        description: logDescription || undefined,
      },
      {
        onSuccess: () => {
          toast.success("Time logged");
          setLogDialogOpen(false);
          setLogHours("");
          setLogDescription("");
          setLogDate(new Date().toISOString().split("T")[0] ?? "");
        },
        onError: () => toast.error("Failed to log time"),
      },
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Clock className="size-4 text-muted-foreground" />
          <span className="text-sm font-semibold">Time Tracking</span>
        </div>
        <Dialog open={logDialogOpen} onOpenChange={setLogDialogOpen}>
          <DialogTrigger
            render={
              <Button size="sm" variant="outline">
                <Plus className="size-3.5" />
                Log time
              </Button>
            }
          />
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Log time</DialogTitle>
            </DialogHeader>
            <div className="flex flex-col gap-4 px-6">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="log-date" className="text-sm font-medium">
                  Date
                </label>
                <Input
                  id="log-date"
                  nativeInput
                  type="date"
                  value={logDate}
                  onChange={(e) => setLogDate(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="log-hours" className="text-sm font-medium">
                  Hours spent
                </label>
                <Input
                  id="log-hours"
                  nativeInput
                  type="text"
                  inputMode="decimal"
                  placeholder="e.g. 2.5"
                  value={logHours}
                  onChange={(e) =>
                    setLogHours(e.target.value.replace(/[^0-9.]/g, ""))
                  }
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="log-description"
                  className="text-sm font-medium"
                >
                  Description{" "}
                  <span className="text-muted-foreground font-normal">
                    (optional)
                  </span>
                </label>
                <Input
                  id="log-description"
                  nativeInput
                  placeholder="What did you work on?"
                  value={logDescription}
                  onChange={(e) => setLogDescription(e.target.value)}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setLogDialogOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={handleLogTime}
                disabled={
                  !logHours ||
                  Number.parseFloat(logHours) <= 0 ||
                  createTimeEntry.isPending
                }
              >
                Log time
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="rounded-lg border bg-background px-4 py-3 flex flex-col gap-2">
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Estimated</span>
          <Popover open={estimateOpen} onOpenChange={setEstimateOpen}>
            <PopoverTrigger
              render={
                <button
                  type="button"
                  className="text-sm underline text-muted-foreground hover:text-foreground transition-colors cursor-pointer bg-transparent border-0 p-0 font-inherit"
                />
              }
            >
              {task?.estimatedTime
                ? formatDuration(task.estimatedTime)
                : "Set estimate"}
            </PopoverTrigger>
            <PopoverContent className="w-56" align="end">
              <div className="flex flex-col gap-2 p-2">
                <p className="text-xs font-medium text-muted-foreground px-1">
                  Estimate (hours)
                </p>
                <Input
                  nativeInput
                  autoFocus
                  type="text"
                  inputMode="decimal"
                  placeholder="e.g. 8"
                  value={estimateInput}
                  onChange={(e) =>
                    setEstimateInput(e.target.value.replace(/[^0-9.]/g, ""))
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSetEstimate();
                  }}
                />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    className="flex-1"
                    onClick={handleSetEstimate}
                    disabled={updateEstimatedTime.isPending}
                  >
                    Set
                  </Button>
                  {task?.estimatedTime ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={handleClearEstimate}
                      disabled={updateEstimatedTime.isPending}
                    >
                      Clear
                    </Button>
                  ) : null}
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>

        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Logged</span>
          <span className="font-semibold">
            {totalLogged > 0 ? formatDuration(totalLogged) : "—"}
          </span>
        </div>

        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Progress</span>
          <Popover open={progressOpen} onOpenChange={setProgressOpen}>
            <PopoverTrigger
              render={
                <button
                  type="button"
                  className="text-sm underline text-muted-foreground hover:text-foreground transition-colors cursor-pointer bg-transparent border-0 p-0 font-inherit"
                />
              }
            >
              {progress}%
            </PopoverTrigger>
            <PopoverContent className="w-48" align="end">
              <div className="flex flex-col gap-2 p-2">
                <p className="text-xs font-medium text-muted-foreground px-1">
                  Progress (0–100)
                </p>
                <Input
                  nativeInput
                  autoFocus
                  type="text"
                  inputMode="numeric"
                  placeholder="0"
                  value={progressInput}
                  onChange={(e) =>
                    setProgressInput(e.target.value.replace(/[^0-9]/g, ""))
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSetProgress();
                  }}
                />
                <Button
                  size="sm"
                  onClick={handleSetProgress}
                  disabled={updateProgress.isPending}
                >
                  Set
                </Button>
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {timeEntries.length > 0 && (
        <div className="flex flex-col gap-2">
          {timeEntries.map((entry) => (
            <div
              key={entry.id}
              className="rounded-lg border bg-background px-4 py-3 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Avatar className="size-7 shrink-0">
                  <AvatarImage src={entry.userImage ?? ""} />
                  <AvatarFallback className="text-xs">
                    {getTimeEntryInitials(entry.userName)}
                  </AvatarFallback>
                </Avatar>
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-sm font-medium truncate">
                    {getTimeEntryDisplayName(entry.userName)}
                  </span>
                  {entry.description?.trim() && (
                    <span className="text-xs text-muted-foreground truncate">
                      {entry.description}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="flex flex-col items-end gap-0.5">
                  <span className="text-xs text-muted-foreground">
                    {formatDateMedium(entry.startTime)}
                  </span>
                  <span className="text-sm font-semibold">
                    {formatDuration(entry.duration)}
                  </span>
                </div>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-destructive transition-colors"
                  onClick={() =>
                    deleteTimeEntry.mutate(entry.id, {
                      onSuccess: () => toast.success("Time entry deleted"),
                      onError: () => toast.error("Failed to delete time entry"),
                    })
                  }
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
