import type Task from "@/types/task";
import TaskAssignToMeLink from "./task-assign-to-me-link";
import TaskAssigneePopover from "./task-assignee-popover";

type TaskAssigneeFieldProps = {
  task: Task;
  workspaceId: string;
  children: React.ReactNode;
  showAssignToMe?: boolean;
  className?: string;
};

export default function TaskAssigneeField({
  task,
  workspaceId,
  children,
  showAssignToMe = true,
  className,
}: TaskAssigneeFieldProps) {
  return (
    <div className={className ?? "flex w-full flex-col gap-0.5"}>
      <TaskAssigneePopover task={task} workspaceId={workspaceId}>
        {children}
      </TaskAssigneePopover>
      {showAssignToMe ? (
        <TaskAssignToMeLink task={task} className="pl-0.5" />
      ) : null}
    </div>
  );
}
