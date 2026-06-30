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
  onCreateIssue: (sprint: Sprint) => void;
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
  onCreateIssue,
}: SprintBlockProps) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(true);

  const { setNodeRef, isOver } = useDroppable({
    id: sprint.id,
    data: {
      type: "sprint",
      sprint,
    },
  });

  const start = formatSprintDate(sprint.startDate, i18n.language);
  const end = formatSprintDate(sprint.endDate, i18n.language);
  const dateRange =
    start && end ? `${start} → ${end}` : start ? start : end ? end : null;

  const statusLabel =
    sprint.status === "active"
      ? t("tasks:sprint.status.active")
      : sprint.status === "completed"
        ? t("tasks:sprint.status.completed")
        : t("tasks:sprint.status.planned");

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "border rounded-lg bg-card overflow-hidden transition-all duration-200",
        isOver
          ? "border-primary bg-accent/35 ring-1 ring-ring"
          : "border-border",
      )}
    >
      <div className="flex flex-col gap-1 px-3 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="text-muted-foreground hover:text-foreground transition-colors shrink-0"
            aria-label={expanded ? "collapse" : "expand"}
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
                  <BacklogTaskRow key={task.id} task={task} />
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
