import type Task from "@/types/task";
import TaskReportToMeLink from "./task-report-to-me-link";
import TaskReporterPopover from "./task-reporter-popover";

type TaskReporterFieldProps = {
  task: Task;
  workspaceId: string;
  children: React.ReactNode;
  showReportToMe?: boolean;
  className?: string;
};

export default function TaskReporterField({
  task,
  workspaceId,
  children,
  showReportToMe = true,
  className,
}: TaskReporterFieldProps) {
  return (
    <div className={className ?? "flex w-full flex-col gap-0.5"}>
      <TaskReporterPopover task={task} workspaceId={workspaceId}>
        {children}
      </TaskReporterPopover>
      {showReportToMe ? <TaskReportToMeLink task={task} /> : null}
    </div>
  );
}
