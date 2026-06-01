import { ChevronDown, ChevronRight, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import type Sprint from "@/types/sprint";

type SprintBlockProps = {
  sprint: Sprint;
  issueCount?: number;
  onEdit: (sprint: Sprint) => void;
  onCreateIssue: (sprint: Sprint) => void;
};

// BR-06: dates are shown as DD/MM/YYYY on the sprint block.
function formatDate(value: string | null) {
  if (!value) return null;
  return new Date(value).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export default function SprintBlock({
  sprint,
  issueCount = 0,
  onEdit,
  onCreateIssue,
}: SprintBlockProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(true);

  const start = formatDate(sprint.startDate);
  const end = formatDate(sprint.endDate);
  const dateRange = start && end ? `${start} - ${end}` : start ? start : null;

  const statusLabel =
    sprint.status === "active"
      ? t("tasks:sprint.status.active")
      : sprint.status === "completed"
        ? t("tasks:sprint.status.completed")
        : t("tasks:sprint.status.planned");

  return (
    <div className="border border-border rounded-lg bg-card overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="text-muted-foreground hover:text-foreground transition-colors"
          aria-label={expanded ? "collapse" : "expand"}
        >
          {expanded ? (
            <ChevronDown className="w-4 h-4" />
          ) : (
            <ChevronRight className="w-4 h-4" />
          )}
        </button>

        <span className="font-medium text-sm text-foreground">
          {sprint.name}
        </span>

        <span
          className={cn(
            "text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded font-medium",
            sprint.status === "active" &&
              "bg-blue-500/15 text-blue-600 dark:text-blue-400",
            sprint.status === "planned" && "bg-muted text-muted-foreground",
            sprint.status === "completed" &&
              "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
          )}
        >
          {statusLabel}
        </span>

        <span className="text-xs text-muted-foreground">
          {t("tasks:sprint.block.issueCount", { count: issueCount })}
        </span>

        {dateRange && (
          <span className="text-xs text-muted-foreground">{dateRange}</span>
        )}

        <div className="ml-auto flex items-center gap-1">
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
        </div>
      </div>

      {sprint.goal && expanded && (
        <div className="px-9 pb-2 text-xs text-muted-foreground italic">
          {t("tasks:sprint.block.goalPrefix", { goal: sprint.goal })}
        </div>
      )}

      {expanded && (
        <div className="border-t border-border/60">
          {issueCount === 0 && (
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
