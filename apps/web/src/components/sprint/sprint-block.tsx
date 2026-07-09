import { useDroppable } from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import {
  CalendarIcon,
  ChevronDown,
  ChevronRight,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import type Sprint from "@/types/sprint";
import type Task from "@/types/task";
import BacklogTaskRow from "../backlog-list-view/backlog-task-row";

type SprintBlockProps = {
  sprint: Sprint;
  tasks?: Task[];
  issueCount?: number;
  onEdit: (sprint: Sprint) => void;
  onStart?: (sprint: Sprint) => void;
  onComplete?: (sprint: Sprint) => void;
  onDelete?: (sprint: Sprint) => void;
  onCreateIssue: (sprint: Sprint) => void;
  allTasks?: Task[];
  disableDragDrop?: boolean;
};

function formatSprintDate(value: string | null, language: string) {
  if (!value) return null;
  let date: Date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    date = new Date(year, month - 1, day);
  } else {
    date = new Date(value);
  }
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(language, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function truncateText(text: string | null | undefined, maxLength: number) {
  if (!text) return "";
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength)}...`;
}

export default function SprintBlock({
  sprint,
  tasks = [],
  issueCount = 0,
  onEdit,
  onStart,
  onComplete,
  onDelete,
  onCreateIssue,
  allTasks = [],
  disableDragDrop = false,
}: SprintBlockProps) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(true);

  const { setNodeRef, isOver } = useDroppable({
    id: sprint.id,
    data: {
      sprintId: sprint.id,
    },
  });

  const language = i18n.language || "en";
  const startDateStr = formatSprintDate(sprint.startDate, language);
  const endDateStr = formatSprintDate(sprint.endDate, language);

  let dateRange = "";
  if (startDateStr && endDateStr) {
    dateRange = `${startDateStr} → ${endDateStr}`;
  } else if (startDateStr) {
    dateRange = `${startDateStr} → ...`;
  }

  const statusLabel =
    sprint.status === "active"
      ? t("tasks:sprint.status.active")
      : sprint.status === "planned"
        ? t("tasks:sprint.status.planned")
        : t("tasks:sprint.status.completed");

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex flex-col gap-3 rounded-lg border border-border/80 bg-card p-3 shadow-xs transition-colors",
        isOver && "bg-accent/40 border-dashed border-primary/50",
      )}
    >
      <div className="flex flex-col gap-2.5 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            className="text-muted-foreground/80 hover:text-foreground shrink-0"
          >
            {expanded ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </button>

          <span
            className="font-medium text-sm text-foreground truncate"
            title={sprint.name}
          >
            {truncateText(sprint.name, 30)}
          </span>

          <span
            className={cn(
              "text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded font-medium shrink-0",
              sprint.status === "active" &&
                "bg-blue-500/15 text-blue-600 dark:text-blue-400",
              sprint.status === "planned" && "bg-muted text-muted-foreground",
              sprint.status === "completed" &&
                "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
            )}
          >
            {statusLabel}
          </span>

          <span className="text-xs text-muted-foreground shrink-0">
            {t("tasks:sprint.block.issueCount", { count: issueCount })}
          </span>

          <div className="ml-auto flex items-center gap-1 shrink-0">
            {sprint.status === "planned" && (
              <Button
                variant="default"
                size="xs"
                disabled={issueCount === 0}
                className="disabled:pointer-events-auto disabled:cursor-not-allowed"
                onClick={() => onStart?.(sprint)}
              >
                Start sprint
              </Button>
            )}
            {sprint.status === "active" && (
              <Button
                variant="default"
                size="xs"
                onClick={() => onComplete?.(sprint)}
              >
                Complete sprint
              </Button>
            )}
            {sprint.status !== "completed" && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onEdit(sprint)}
                title={t("tasks:sprint.actions.edit")}
              >
                <Pencil className="w-3.5 h-3.5" />
              </Button>
            )}
            {sprint.status === "planned" && issueCount === 0 && (
              <Button
                variant="ghost"
                className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete?.(sprint);
                }}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>
        </div>

        {(dateRange || sprint.goal) && (
          <div className="flex items-center gap-3 pl-6 text-xs text-muted-foreground min-w-0">
            {dateRange && (
              <div className="flex items-center gap-1.5 shrink-0">
                <CalendarIcon className="w-3.5 h-3.5 text-muted-foreground/80" />
                <span>{dateRange}</span>
              </div>
            )}
            {sprint.goal && (
              <span
                className="italic truncate flex-1 min-w-0"
                title={sprint.goal}
              >
                &quot;{truncateText(sprint.goal, 30)}&quot;
              </span>
            )}
          </div>
        )}
      </div>

      {expanded && (
        <div className="border-t border-border/60 bg-card">
          {tasks.length > 0 ? (
            <SortableContext
              items={tasks}
              strategy={verticalListSortingStrategy}
            >
              <div className="divide-y divide-border/40">
                {tasks.map((task) => (
                  <BacklogTaskRow
                    key={task.id}
                    task={task}
                    depth={0}
                    allTasks={allTasks}
                    disableDragDrop={disableDragDrop}
                  />
                ))}
              </div>
            </SortableContext>
          ) : (
            <div className="px-9 py-3 text-xs text-muted-foreground">
              {t("tasks:sprint.block.emptyIssues")}
            </div>
          )}
          {sprint.status !== "completed" && (
            <button
              type="button"
              onClick={() => onCreateIssue(sprint)}
              className="flex w-full items-center gap-1.5 px-3 py-2 text-xs text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors border-t border-border/60"
            >
              <Plus className="w-3.5 h-3.5" />
              {t("tasks:sprint.block.createIssue")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
