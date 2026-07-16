import { Check, Search, X } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import useAuth from "@/components/providers/auth-provider/hooks/use-auth";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useUpdateTaskReporter } from "@/hooks/mutations/task/use-update-task-reporter";
import { useGetActiveWorkspaceUsers } from "@/hooks/queries/workspace-users/use-get-active-workspace-users";
import { getAvatarFallback } from "@/lib/avatar";
import { toast } from "@/lib/toast";
import type Task from "@/types/task";

type TaskReporterPopoverProps = {
  task: Task;
  workspaceId: string;
  children: React.ReactNode;
};

export default function TaskReporterPopover({
  task,
  workspaceId,
  children,
}: TaskReporterPopoverProps) {
  const { user: currentUser } = useAuth();
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const { mutateAsync: updateReporter, isPending } = useUpdateTaskReporter();
  const { data: workspaceUsers } = useGetActiveWorkspaceUsers(workspaceId);

  const users = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return (workspaceUsers?.members ?? [])
      .map((member) => ({
        id: member.userId,
        name: member.user?.name ?? member.userId,
        email: member.user?.email ?? "",
        image: member.user?.image ?? "",
      }))
      .filter(
        (user) =>
          !query ||
          user.name.toLowerCase().includes(query) ||
          user.email.toLowerCase().includes(query),
      );
  }, [searchQuery, workspaceUsers]);

  const handleReporterChange = useCallback(
    async (reporterId: string) => {
      try {
        await updateReporter({
          taskId: task.id,
          projectId: task.projectId,
          reporterId,
        });
        setOpen(false);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to update task reporter",
        );
      }
    },
    [task.id, task.projectId, updateReporter],
  );

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) setSearchQuery("");
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <div className="relative flex items-center gap-2 border-b border-border p-2">
          <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <input
            // biome-ignore lint/a11y/noAutofocus: focus search input on popover open
            autoFocus
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search reporter..."
            aria-label="Search reporter"
            className="w-full border-none bg-transparent pr-6 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              className="absolute right-2 text-muted-foreground hover:text-foreground"
              onClick={() => setSearchQuery("")}
              aria-label="Clear reporter search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        <div className="max-h-80 space-y-1 overflow-y-auto p-1">
          {currentUser?.id && task.reporterId !== currentUser.id ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-full justify-start gap-2 px-2"
              disabled={isPending}
              onClick={() => handleReporterChange(currentUser.id)}
            >
              <Avatar className="h-6 w-6">
                <AvatarImage
                  src={currentUser.image ?? ""}
                  alt={currentUser.name || ""}
                />
                <AvatarFallback className="border border-border/30 text-xs font-medium">
                  {getAvatarFallback(currentUser.name, currentUser.email)}
                </AvatarFallback>
              </Avatar>
              <span className="truncate text-sm text-primary">
                Report to me
              </span>
            </Button>
          ) : null}

          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-full justify-start gap-2 px-2"
            disabled={isPending}
            onClick={() => handleReporterChange("")}
          >
            <div className="flex h-6 w-6 items-center justify-center rounded-full border border-border bg-muted">
              <span className="text-[10px] font-medium text-muted-foreground">
                ?
              </span>
            </div>
            <span className="text-sm">No reporter</span>
            {!task.reporterId ? <Check className="ml-auto h-4 w-4" /> : null}
          </Button>

          {users.length === 0 ? (
            <p className="px-2 py-3 text-center text-xs text-muted-foreground">
              No reporters found
            </p>
          ) : (
            users.map((user) => (
              <Button
                key={user.id}
                variant="ghost"
                size="sm"
                className="h-8 w-full justify-start gap-2 px-2"
                disabled={isPending}
                onClick={() => handleReporterChange(user.id)}
              >
                <Avatar className="h-6 w-6">
                  <AvatarImage src={user.image} alt={user.name} />
                  <AvatarFallback className="border border-border/30 text-xs font-medium">
                    {getAvatarFallback(user.name, user.email)}
                  </AvatarFallback>
                </Avatar>
                <span className="truncate text-sm">{user.name}</span>
                {task.reporterId === user.id ? (
                  <Check className="ml-auto h-4 w-4 shrink-0" />
                ) : null}
              </Button>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
