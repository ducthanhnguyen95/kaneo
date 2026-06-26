import {
  Bookmark,
  Bug,
  CheckSquare,
  Copy,
  FlaskConical,
  GitPullRequest,
  HelpCircle,
  Zap,
} from "lucide-react";
import type { TaskType } from "@/types/task";

const TYPE_CONFIG: Record<
  TaskType,
  { label: string; icon: React.ReactNode; className: string }
> = {
  epic: {
    label: "Epic",
    icon: <Zap className="w-3 h-3" />,
    className:
      "bg-pink-100 text-pink-600 border-pink-200 dark:bg-pink-950 dark:text-pink-400 dark:border-pink-800",
  },
  story: {
    label: "Story",
    icon: <Bookmark className="w-3 h-3" />,
    className:
      "bg-green-100 text-green-600 border-green-200 dark:bg-green-950 dark:text-green-400 dark:border-green-800",
  },
  task: {
    label: "Task",
    icon: <CheckSquare className="w-3 h-3" />,
    className:
      "bg-blue-100 text-blue-600 border-blue-200 dark:bg-blue-950 dark:text-blue-400 dark:border-blue-800",
  },
  subtask: {
    label: "Subtask",
    icon: <Copy className="w-3 h-3" />,
    className:
      "bg-blue-100 text-blue-600 border-blue-200 dark:bg-blue-950 dark:text-blue-400 dark:border-blue-800",
  },
  bug: {
    label: "Bug",
    icon: <Bug className="w-3 h-3" />,
    className:
      "bg-red-100 text-red-600 border-red-200 dark:bg-red-950 dark:text-red-400 dark:border-red-800",
  },
  change_request: {
    label: "Change Request",
    icon: <GitPullRequest className="w-3 h-3" />,
    className:
      "bg-amber-100 text-amber-600 border-amber-200 dark:bg-amber-950 dark:text-amber-400 dark:border-amber-800",
  },
  uat_bug: {
    label: "UAT Bug",
    icon: <FlaskConical className="w-3 h-3" />,
    className:
      "bg-orange-100 text-orange-600 border-orange-200 dark:bg-orange-950 dark:text-orange-400 dark:border-orange-800",
  },
  other: {
    label: "Other",
    icon: <HelpCircle className="w-3 h-3" />,
    className:
      "bg-purple-100 text-purple-600 border-purple-200 dark:bg-purple-950 dark:text-purple-400 dark:border-purple-800",
  },
};

type TaskTypeBadgeProps = {
  type: TaskType;
  showLabel?: boolean;
};

export default function TaskTypeBadge({
  type,
  showLabel = false,
}: TaskTypeBadgeProps) {
  const config = TYPE_CONFIG[type] ?? TYPE_CONFIG.task;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${config.className}`}
    >
      {config.icon}
      {showLabel && <span>{config.label}</span>}
    </span>
  );
}
