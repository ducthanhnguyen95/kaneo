import useAuth from "@/components/providers/auth-provider/hooks/use-auth";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useUpdateTaskReporter } from "@/hooks/mutations/task/use-update-task-reporter";
import { getAvatarFallback } from "@/lib/avatar";
import { toast } from "@/lib/toast";
import type Task from "@/types/task";

export default function TaskReportToMeLink({ task }: { task: Task }) {
  const { user } = useAuth();
  const { mutateAsync: updateReporter, isPending } = useUpdateTaskReporter();

  if (!user?.id || task.reporterId === user.id) return null;

  const handleReportToMe = async () => {
    try {
      await updateReporter({
        taskId: task.id,
        projectId: task.projectId,
        reporterId: user.id,
      });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to update task reporter",
      );
    }
  };

  return (
    <div className="flex items-center gap-2 px-1.5 pl-2">
      <Avatar className="h-6 w-6 shrink-0">
        <AvatarImage src={user.image ?? ""} alt={user.name || ""} />
        <AvatarFallback className="border border-border/30 text-xs font-medium">
          {getAvatarFallback(user.name, user.email)}
        </AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-xs font-medium text-foreground">
          {user.name || user.email}
        </span>
        <button
          type="button"
          className="w-fit text-xs text-primary hover:underline disabled:pointer-events-none disabled:opacity-50"
          disabled={isPending}
          onClick={handleReportToMe}
        >
          Report to me
        </button>
      </div>
    </div>
  );
}
