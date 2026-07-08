import { PanelsTopLeft, Plus, Rows3 } from "lucide-react";
import { useTranslation } from "react-i18next";
import SortControl from "@/components/common/sort-control";
import TaskFilterControl from "@/components/common/task-filter-control";
import type { BoardFilters } from "@/hooks/use-task-filters";
import type { SortConfig } from "@/lib/sort-tasks";
import type { ProjectWithTasks } from "@/types/project";

type WorkspaceLabel = {
  id: string;
  name: string;
  color: string;
};

type ActiveUsers = {
  members?: Array<{
    userId: string;
    user?: {
      image?: string | null;
      name?: string | null;
    } | null;
  }>;
};

type BoardToolbarProps = {
  project?: ProjectWithTasks | null;
  filters: BoardFilters;
  updateFilter: (
    key: keyof BoardFilters,
    value: BoardFilters[keyof BoardFilters],
  ) => void;
  updateLabelFilter: (labelId: string) => void;
  clearFilters: () => void;
  hasActiveFilters: boolean;
  users?: ActiveUsers;
  workspaceLabels: WorkspaceLabel[];
  viewMode: "board" | "list";
  setViewMode: (mode: "board" | "list") => void;
  sort: SortConfig;
  onSortChange: (sort: SortConfig) => void;
  onCreateTask?: () => void;
};

export default function BoardToolbar({
  project,
  filters,
  updateFilter,
  updateLabelFilter,
  clearFilters,
  hasActiveFilters,
  users,
  workspaceLabels,
  viewMode,
  setViewMode,
  sort,
  onSortChange,
  onCreateTask,
}: BoardToolbarProps) {
  const { t } = useTranslation();

  return (
    <div className="border-border/80 border-b bg-card/80 backdrop-blur supports-[backdrop-filter]:bg-card/70">
      <div className="flex min-h-10 items-center px-2 py-1.5 md:px-3">
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <TaskFilterControl
            project={project}
            filters={filters}
            updateFilter={updateFilter}
            updateLabelFilter={updateLabelFilter}
            clearFilters={clearFilters}
            hasActiveFilters={hasActiveFilters}
            users={users}
            workspaceLabels={workspaceLabels}
          >
            <SortControl sort={sort} onSortChange={onSortChange} />

            {onCreateTask && (
              <button
                type="button"
                onClick={onCreateTask}
                className="inline-flex h-7 items-center gap-1 rounded-md bg-foreground text-background px-2.5 text-xs font-semibold hover:bg-foreground/90 transition-colors cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                {t("common:actions.create", { defaultValue: "Create" })}
              </button>
            )}
          </TaskFilterControl>

          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              className={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors ${
                viewMode === "board"
                  ? "bg-accent text-foreground"
                  : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
              }`}
              onClick={() => setViewMode("board")}
            >
              <PanelsTopLeft className="h-3 w-3" />
              {t("tasks:view.board")}
            </button>
            <button
              type="button"
              className={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors ${
                viewMode === "list"
                  ? "bg-accent text-foreground"
                  : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
              }`}
              onClick={() => setViewMode("list")}
            >
              <Rows3 className="h-3 w-3" />
              {t("tasks:view.list")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
