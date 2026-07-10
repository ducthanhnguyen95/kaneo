import { useTranslation } from "react-i18next";
import useAuth from "@/components/providers/auth-provider/hooks/use-auth";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useUpdateTaskAssignee } from "@/hooks/mutations/task/use-update-task-assignee";
import { toast } from "@/lib/toast";
import type Task from "@/types/task";

type TaskAssignToMeLinkProps = {
  task: Task;
  className?: string;
};

export default function TaskAssignToMeLink({
  task,
  className,
}: TaskAssignToMeLinkProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { mutateAsync: updateTaskAssignee, isPending } =
    useUpdateTaskAssignee();

  if (!user?.id || task.userId === user.id) {
    return null;
  }

  const handleAssignToMe = async () => {
    try {
      await updateTaskAssignee({
        ...task,
        userId: user.id,
      });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("tasks:popover.assignee.updateError"),
      );
    }
  };

  return (
    <div className={className}>
      <div className="flex items-center gap-2 px-1.5">
        <Avatar className="h-6 w-6 shrink-0">
          <AvatarImage src={user.image ?? ""} alt={user.name || ""} />
          <AvatarFallback className="text-xs font-medium border border-border/30">
            {user.name?.charAt(0).toUpperCase() ?? "?"}
          </AvatarFallback>
        </Avatar>
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-xs font-medium text-foreground">
            {user.name || user.email}
          </span>
          <button
            type="button"
            className="w-fit text-xs text-primary hover:underline disabled:pointer-events-none disabled:opacity-50"
            onClick={handleAssignToMe}
            disabled={isPending}
          >
            {t("tasks:popover.assignee.assignToMe")}
          </button>
        </div>
      </div>
    </div>
  );
}
