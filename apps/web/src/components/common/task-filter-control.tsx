import { Filter, X } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { useTranslation } from "react-i18next";
import TaskTypeBadge from "@/components/task/task-type-badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/menu";
import labelColors from "@/constants/label-colors";
import { useGetSprints } from "@/hooks/queries/sprint/use-get-sprints";
import {
  type BoardFilters,
  DUE_DATE_FILTER_VALUES,
} from "@/hooks/use-task-filters";
import { getColumnIcon } from "@/lib/column";
import { getPriorityLabel } from "@/lib/i18n/domain";
import { getPriorityIcon } from "@/lib/priority";
import type { ProjectWithTasks } from "@/types/project";
import { TASK_TYPES, type TaskType } from "@/types/task";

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

type TaskFilterControlProps = {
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
  // Extra controls (e.g. SortControl, create button) rendered between the
  // filter dropdown and the active filter chips so consumers keep control of
  // their toolbar layout.
  children?: ReactNode;
};

function CheckSlot({ checked }: { checked: boolean }) {
  return (
    <span
      className={`inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] border ${
        checked
          ? "border-primary bg-primary text-primary-foreground"
          : "border-input bg-background"
      }`}
    >
      {checked ? "✓" : null}
    </span>
  );
}

type ActiveFilterChipProps = {
  subject: string;
  operator: string;
  value: ReactNode;
  onClear: () => void;
};

function ActiveFilterChip({
  subject,
  operator,
  value,
  onClear,
}: ActiveFilterChipProps) {
  return (
    <div className="inline-flex h-7 items-center rounded-md border border-border bg-background text-xs shadow-xs">
      <span className="px-2 font-medium text-foreground">{subject}</span>
      <span className="h-full w-px bg-border" />
      <span className="px-2 text-foreground/80">{operator}</span>
      <span className="h-full w-px bg-border" />
      <span className="flex px-2 text-foreground">{value}</span>
      <span className="h-full w-px bg-border" />
      <button
        className="inline-flex h-full w-7 items-center justify-center rounded-r-md text-foreground/70 hover:bg-accent/70 hover:text-foreground"
        onClick={onClear}
        type="button"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function StackedIcons({
  items,
  itemClassName,
}: {
  items: Array<{ id: string; node: ReactNode }>;
  itemClassName?: string;
}) {
  if (items.length === 0) return null;

  return (
    <span className="inline-flex items-center -space-x-1.5">
      {items.slice(0, 3).map((item) => (
        <span
          key={item.id}
          className={`inline-flex size-4 items-center justify-center rounded-full bg-background ${itemClassName ?? ""}`}
        >
          {item.node}
        </span>
      ))}
    </span>
  );
}

export default function TaskFilterControl({
  project,
  filters,
  updateFilter,
  updateLabelFilter,
  clearFilters,
  hasActiveFilters,
  users,
  workspaceLabels,
  children,
}: TaskFilterControlProps) {
  const { t } = useTranslation();
  const selectedStatusIds = filters.status ?? [];
  const selectedPriorityIds = filters.priority ?? [];
  const selectedAssigneeIds = filters.assignee ?? [];
  const selectedDueDateFilters = filters.dueDate ?? [];
  const selectedSprintIds = filters.sprint ?? [];
  const selectedTypes = filters.type ?? [];

  const { data: sprints = [] } = useGetSprints(project?.id ?? "");

  const sortedSprints = useMemo(() => {
    return [...sprints].sort((a, b) => {
      const dateA = a.startDate
        ? new Date(a.startDate).getTime()
        : new Date(a.createdAt).getTime();
      const dateB = b.startDate
        ? new Date(b.startDate).getTime()
        : new Date(b.createdAt).getTime();
      return dateB - dateA;
    });
  }, [sprints]);

  const toggleSprintFilter = (sprintId: string) => {
    if (sprintId === "no-sprints") {
      const isSelected = selectedSprintIds.includes("no-sprints");
      updateFilter("sprint", isSelected ? null : ["no-sprints"]);
      return;
    }

    const next = selectedSprintIds.includes(sprintId)
      ? selectedSprintIds.filter((id) => id !== sprintId)
      : [...selectedSprintIds.filter((id) => id !== "no-sprints"), sprintId];

    updateFilter("sprint", next.length > 0 ? next : null);
  };

  const getStatusDisplayName = (statusId: string) => {
    const column = project?.columns?.find((col) => col.id === statusId);
    return column?.name || statusId;
  };
  const getStatusIcon = (statusId: string) => {
    const column = project?.columns?.find((col) => col.id === statusId);
    return getColumnIcon(statusId, column?.isFinal);
  };

  const getPriorityDisplayName = (priority: string) =>
    getPriorityLabel(priority);

  const getAssigneeDisplayName = (userId: string) => {
    const member = users?.members?.find((m) => m.userId === userId);
    return member?.user?.name || t("common:people.unknown");
  };
  const getAssigneeAvatar = (userId: string) => {
    const member = users?.members?.find((m) => m.userId === userId);
    return (
      <Avatar className="h-4 w-4">
        <AvatarImage
          src={member?.user?.image ?? ""}
          alt={member?.user?.name || ""}
        />
        <AvatarFallback className="border border-border/30 text-[9px] font-medium">
          {member?.user?.name?.charAt(0).toUpperCase() || "?"}
        </AvatarFallback>
      </Avatar>
    );
  };

  const uniqueLabels = workspaceLabels.reduce(
    (acc: WorkspaceLabel[], label: WorkspaceLabel) => {
      const existing = acc.find(
        (l) => l.name === label.name && l.color === label.color,
      );
      if (!existing) acc.push(label);
      return acc;
    },
    [],
  );

  const isLabelGroupSelected = (label: { name: string; color: string }) => {
    return workspaceLabels
      .filter((l) => l.name === label.name && l.color === label.color)
      .some((l) => filters.labels?.includes(l.id));
  };

  // A logical label is denormalized into one row per task, so a single
  // selected label can contribute several ids to filters.labels. Count unique
  // label groups instead of raw ids so the chip reflects the real selection.
  const selectedLabelGroupCount = uniqueLabels.filter((label) =>
    isLabelGroupSelected(label),
  ).length;

  const toggleStatusFilter = (statusId: string) => {
    const exists = selectedStatusIds.includes(statusId);
    const next = exists
      ? selectedStatusIds.filter((id) => id !== statusId)
      : [...selectedStatusIds, statusId];
    updateFilter("status", next.length > 0 ? next : null);
  };

  const togglePriorityFilter = (priority: string) => {
    const exists = selectedPriorityIds.includes(priority);
    const next = exists
      ? selectedPriorityIds.filter((id) => id !== priority)
      : [...selectedPriorityIds, priority];
    updateFilter("priority", next.length > 0 ? next : null);
  };

  const toggleAssigneeFilter = (userId: string) => {
    const exists = selectedAssigneeIds.includes(userId);
    const next = exists
      ? selectedAssigneeIds.filter((id) => id !== userId)
      : [...selectedAssigneeIds, userId];
    updateFilter("assignee", next.length > 0 ? next : null);
  };

  const toggleTypeFilter = (type: TaskType) => {
    const exists = selectedTypes.includes(type);
    const next = exists
      ? selectedTypes.filter((id) => id !== type)
      : [...selectedTypes, type];
    updateFilter("type", next.length > 0 ? next : null);
  };

  const getTypeDisplayName = (type: string) => t(`tasks:types.${type}`);

  const toggleDueDateFilter = (dueDate: string) => {
    const exists = selectedDueDateFilters.includes(dueDate);
    const next = exists
      ? selectedDueDateFilters.filter((id) => id !== dueDate)
      : [...selectedDueDateFilters, dueDate];
    updateFilter("dueDate", next.length > 0 ? next : null);
  };

  const toggleLabelGroup = (label: { name: string; color: string }) => {
    const matching = workspaceLabels.filter(
      (l) => l.name === label.name && l.color === label.color,
    );
    const anySelected = matching.some((l) => filters.labels?.includes(l.id));

    for (const l of matching) {
      if (
        (anySelected && filters.labels?.includes(l.id)) ||
        (!anySelected && !filters.labels?.includes(l.id))
      ) {
        updateLabelFilter(l.id);
      }
    }
  };

  const clearLabelFilters = () => {
    if (!filters.labels || filters.labels.length === 0) return;
    for (const labelId of filters.labels) updateLabelFilter(labelId);
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-foreground text-xs font-medium outline-none ring-0 hover:bg-accent/60"
            />
          }
        >
          <Filter className="h-3 w-3" />
          {t("common:actions.filter")}
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-56" align="start">
          <DropdownMenuGroup>
            <DropdownMenuLabel className="text-[11px] uppercase tracking-wide">
              {t("tasks:boardFilters.filterBy")}
            </DropdownMenuLabel>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />

          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="h-8 rounded-md text-sm">
              {t("tasks:boardFilters.subjects.status")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-72">
              <div className="grid grid-cols-1 gap-1 p-1">
                <button
                  className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-left text-xs ${
                    selectedStatusIds.length === 0
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground/90 hover:bg-accent/60 hover:text-foreground"
                  }`}
                  onClick={() => updateFilter("status", null)}
                  type="button"
                >
                  <CheckSlot checked={selectedStatusIds.length === 0} />
                  {t("tasks:boardFilters.allStatuses")}
                </button>
                {project?.columns?.map((column) => (
                  <button
                    key={column.id}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-left text-xs ${
                      selectedStatusIds.includes(column.id)
                        ? "bg-accent text-accent-foreground"
                        : "text-foreground/90 hover:bg-accent/60 hover:text-foreground"
                    }`}
                    onClick={() => toggleStatusFilter(column.id)}
                    type="button"
                  >
                    <CheckSlot
                      checked={selectedStatusIds.includes(column.id)}
                    />
                    <span className="inline-flex h-4 w-4 items-center justify-center">
                      {getStatusIcon(column.id)}
                    </span>
                    <span className="truncate">{column.name}</span>
                  </button>
                ))}
              </div>
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="h-8 rounded-md text-sm">
              {t("tasks:boardFilters.subjects.priority")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-72">
              <div className="grid grid-cols-1 gap-1 p-1">
                <button
                  className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-left text-xs ${
                    selectedPriorityIds.length === 0
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground/90 hover:bg-accent/60 hover:text-foreground"
                  }`}
                  onClick={() => updateFilter("priority", null)}
                  type="button"
                >
                  <CheckSlot checked={selectedPriorityIds.length === 0} />
                  {t("tasks:boardFilters.allPriorities")}
                </button>
                {["urgent", "high", "medium", "low"].map((priority) => (
                  <button
                    key={priority}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-left text-xs ${
                      selectedPriorityIds.includes(priority)
                        ? "bg-accent text-accent-foreground"
                        : "text-foreground/90 hover:bg-accent/60 hover:text-foreground"
                    }`}
                    onClick={() => togglePriorityFilter(priority)}
                    type="button"
                  >
                    <CheckSlot
                      checked={selectedPriorityIds.includes(priority)}
                    />
                    <span className="inline-flex h-4 w-4 items-center justify-center [&>svg]:h-4 [&>svg]:w-4">
                      {getPriorityIcon(priority)}
                    </span>
                    <span className="truncate capitalize">
                      {getPriorityDisplayName(priority)}
                    </span>
                  </button>
                ))}
              </div>
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="h-8 rounded-md text-sm">
              {t("tasks:boardFilters.subjects.assignee")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-64">
              <div className="grid grid-cols-1 gap-1 p-1">
                <button
                  className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-left text-xs ${
                    selectedAssigneeIds.length === 0
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground/90 hover:bg-accent/60 hover:text-foreground"
                  }`}
                  onClick={() => updateFilter("assignee", null)}
                  type="button"
                >
                  <CheckSlot checked={selectedAssigneeIds.length === 0} />
                  {t("tasks:boardFilters.allAssignees")}
                </button>
                {users?.members?.map((member) => (
                  <button
                    key={member.userId}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-left text-xs ${
                      selectedAssigneeIds.includes(member.userId)
                        ? "bg-accent text-accent-foreground"
                        : "text-foreground/90 hover:bg-accent/60 hover:text-foreground"
                    }`}
                    onClick={() => toggleAssigneeFilter(member.userId)}
                    type="button"
                  >
                    <CheckSlot
                      checked={selectedAssigneeIds.includes(member.userId)}
                    />
                    <span className="inline-flex items-center gap-2">
                      <Avatar className="h-5 w-5">
                        <AvatarImage
                          src={member.user?.image ?? ""}
                          alt={member.user?.name || ""}
                        />
                        <AvatarFallback className="border border-border/30 text-[10px] font-medium">
                          {member.user?.name?.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <span>{member.user?.name}</span>
                    </span>
                  </button>
                ))}
              </div>
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="h-8 rounded-md text-sm">
              {t("tasks:boardFilters.subjects.dueDate")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-56">
              <div className="grid grid-cols-1 gap-1 p-1">
                <button
                  className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-left text-xs ${
                    selectedDueDateFilters.length === 0
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground/90 hover:bg-accent/60 hover:text-foreground"
                  }`}
                  onClick={() => updateFilter("dueDate", null)}
                  type="button"
                >
                  <CheckSlot checked={selectedDueDateFilters.length === 0} />
                  {t("tasks:boardFilters.allDueDates")}
                </button>
                {[
                  DUE_DATE_FILTER_VALUES.dueThisWeek,
                  DUE_DATE_FILTER_VALUES.dueNextWeek,
                  DUE_DATE_FILTER_VALUES.noDueDate,
                ].map((dueDate) => (
                  <button
                    key={dueDate}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-left text-xs ${
                      selectedDueDateFilters.includes(dueDate)
                        ? "bg-accent text-accent-foreground"
                        : "text-foreground/90 hover:bg-accent/60 hover:text-foreground"
                    }`}
                    onClick={() => toggleDueDateFilter(dueDate)}
                    type="button"
                  >
                    <CheckSlot
                      checked={selectedDueDateFilters.includes(dueDate)}
                    />
                    {t(
                      `tasks:backlog.filters.${
                        dueDate === DUE_DATE_FILTER_VALUES.dueThisWeek
                          ? "dueThisWeek"
                          : dueDate === DUE_DATE_FILTER_VALUES.dueNextWeek
                            ? "dueNextWeek"
                            : "noDueDate"
                      }`,
                    )}
                  </button>
                ))}
              </div>
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="h-8 rounded-md text-sm">
              {t("tasks:properties.labels")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-64">
              <DropdownMenuItem
                onClick={clearLabelFilters}
                className="h-8 rounded-md text-sm"
              >
                <CheckSlot
                  checked={!filters.labels || filters.labels.length === 0}
                />
                {t("tasks:boardFilters.allLabels")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {uniqueLabels.length > 0 ? (
                uniqueLabels.map((label) => (
                  <DropdownMenuItem
                    key={label.id}
                    onClick={() => toggleLabelGroup(label)}
                    className="h-8 rounded-md text-sm"
                  >
                    <CheckSlot checked={isLabelGroupSelected(label)} />
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor:
                          labelColors.find((c) => c.value === label.color)
                            ?.color || "var(--color-neutral-400)",
                      }}
                    />
                    <span className="max-w-20 truncate">{label.name}</span>
                  </DropdownMenuItem>
                ))
              ) : (
                <DropdownMenuItem
                  disabled
                  className="h-8 rounded-md text-sm text-muted-foreground"
                >
                  {t("tasks:labels.empty")}
                </DropdownMenuItem>
              )}
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="h-8 rounded-md text-sm">
              Sprint
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-64">
              <div className="grid grid-cols-1 gap-1 p-1">
                <button
                  className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-left text-xs ${
                    selectedSprintIds.length === 0
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground/90 hover:bg-accent/60 hover:text-foreground"
                  }`}
                  onClick={() => updateFilter("sprint", null)}
                  type="button"
                >
                  <CheckSlot checked={selectedSprintIds.length === 0} />
                  All sprints
                </button>
                {sortedSprints.map((sprint) => (
                  <button
                    key={sprint.id}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-left text-xs ${
                      selectedSprintIds.includes(sprint.id)
                        ? "bg-accent text-accent-foreground"
                        : "text-foreground/90 hover:bg-accent/60 hover:text-foreground"
                    }`}
                    onClick={() => toggleSprintFilter(sprint.id)}
                    type="button"
                  >
                    <CheckSlot
                      checked={selectedSprintIds.includes(sprint.id)}
                    />
                    <span className="truncate">{sprint.name}</span>
                  </button>
                ))}
                <button
                  className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-left text-xs ${
                    selectedSprintIds.includes("no-sprints")
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground/90 hover:bg-accent/60 hover:text-foreground"
                  }`}
                  onClick={() => toggleSprintFilter("no-sprints")}
                  type="button"
                >
                  <CheckSlot
                    checked={selectedSprintIds.includes("no-sprints")}
                  />
                  No sprints
                </button>
              </div>
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="h-8 rounded-md text-sm">
              {t("tasks:boardFilters.subjects.type")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-72">
              <div className="grid grid-cols-1 gap-1 p-1">
                <button
                  className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-left text-xs ${
                    selectedTypes.length === 0
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground/90 hover:bg-accent/60 hover:text-foreground"
                  }`}
                  onClick={() => updateFilter("type", null)}
                  type="button"
                >
                  <CheckSlot checked={selectedTypes.length === 0} />
                  {t("tasks:boardFilters.allTypes")}
                </button>
                {TASK_TYPES.map((type) => (
                  <button
                    key={type}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-left text-xs ${
                      selectedTypes.includes(type)
                        ? "bg-accent text-accent-foreground"
                        : "text-foreground/90 hover:bg-accent/60 hover:text-foreground"
                    }`}
                    onClick={() => toggleTypeFilter(type)}
                    type="button"
                  >
                    <CheckSlot checked={selectedTypes.includes(type)} />
                    <TaskTypeBadge type={type} />
                    <span className="truncate">{getTypeDisplayName(type)}</span>
                  </button>
                ))}
              </div>
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          {hasActiveFilters && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={clearFilters}
                className="h-8 rounded-md text-sm text-muted-foreground"
              >
                {t("common:actions.clearAllFilters")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {children}

      {selectedStatusIds.length > 0 && (
        <ActiveFilterChip
          subject={t("tasks:boardFilters.subjects.status")}
          operator={t("tasks:boardFilters.operators.isAnyOf")}
          value={
            <span className="inline-flex items-center gap-1.5">
              <StackedIcons
                items={selectedStatusIds.map((statusId) => ({
                  id: statusId,
                  node: getStatusIcon(statusId),
                }))}
                itemClassName="[&>svg]:h-3.5 [&>svg]:w-3.5"
              />
              <span>
                {selectedStatusIds.length === 1
                  ? getStatusDisplayName(selectedStatusIds[0])
                  : t("tasks:boardFilters.selectedCount", {
                      count: selectedStatusIds.length,
                    })}
              </span>
            </span>
          }
          onClear={() => updateFilter("status", null)}
        />
      )}

      {selectedPriorityIds.length > 0 && (
        <ActiveFilterChip
          subject={t("tasks:boardFilters.subjects.priority")}
          operator={t("tasks:boardFilters.operators.isAnyOf")}
          value={
            <span className="inline-flex items-center gap-1.5">
              <StackedIcons
                items={selectedPriorityIds.map((priority) => ({
                  id: priority,
                  node: getPriorityIcon(priority),
                }))}
              />
              <span>
                {selectedPriorityIds.length === 1
                  ? getPriorityDisplayName(selectedPriorityIds[0])
                  : t("tasks:boardFilters.selectedCount", {
                      count: selectedPriorityIds.length,
                    })}
              </span>
            </span>
          }
          onClear={() => updateFilter("priority", null)}
        />
      )}

      {selectedTypes.length > 0 && (
        <ActiveFilterChip
          subject={t("tasks:boardFilters.subjects.type")}
          operator={t("tasks:boardFilters.operators.isAnyOf")}
          value={
            <span className="inline-flex items-center gap-1.5">
              <TaskTypeBadge type={selectedTypes[0] as TaskType} />
              <span>
                {selectedTypes.length === 1
                  ? getTypeDisplayName(selectedTypes[0])
                  : t("tasks:boardFilters.selectedCount", {
                      count: selectedTypes.length,
                    })}
              </span>
            </span>
          }
          onClear={() => updateFilter("type", null)}
        />
      )}

      {selectedAssigneeIds.length > 0 && (
        <ActiveFilterChip
          subject={t("tasks:boardFilters.subjects.assignee")}
          operator={t("tasks:boardFilters.operators.isAnyOf")}
          value={
            <span className="inline-flex items-center gap-1.5">
              <StackedIcons
                items={selectedAssigneeIds.map((userId) => ({
                  id: userId,
                  node: getAssigneeAvatar(userId),
                }))}
              />
              <span>
                {selectedAssigneeIds.length === 1
                  ? getAssigneeDisplayName(selectedAssigneeIds[0])
                  : t("tasks:boardFilters.selectedCount", {
                      count: selectedAssigneeIds.length,
                    })}
              </span>
            </span>
          }
          onClear={() => updateFilter("assignee", null)}
        />
      )}

      {selectedDueDateFilters.length > 0 && (
        <ActiveFilterChip
          subject={t("tasks:boardFilters.subjects.dueDate")}
          operator={t("tasks:boardFilters.operators.isAnyOf")}
          value={
            selectedDueDateFilters.length === 1
              ? t(
                  `tasks:backlog.filters.${
                    selectedDueDateFilters[0] ===
                    DUE_DATE_FILTER_VALUES.dueThisWeek
                      ? "dueThisWeek"
                      : selectedDueDateFilters[0] ===
                          DUE_DATE_FILTER_VALUES.dueNextWeek
                        ? "dueNextWeek"
                        : "noDueDate"
                  }`,
                )
              : t("tasks:boardFilters.selectedCount", {
                  count: selectedDueDateFilters.length,
                })
          }
          onClear={() => updateFilter("dueDate", null)}
        />
      )}

      {selectedLabelGroupCount > 0 && (
        <ActiveFilterChip
          subject={t("tasks:boardFilters.subjects.labels")}
          operator={t("tasks:boardFilters.operators.includeAnyOf")}
          value={t("tasks:boardFilters.selectedCount", {
            count: selectedLabelGroupCount,
          })}
          onClear={clearLabelFilters}
        />
      )}

      {selectedSprintIds.length > 0 && (
        <ActiveFilterChip
          subject="Sprint"
          operator={t("tasks:boardFilters.operators.isAnyOf")}
          value={
            <span>
              {selectedSprintIds.length === 1
                ? (() => {
                    const name =
                      selectedSprintIds[0] === "no-sprints"
                        ? "No sprints"
                        : sprints.find((s) => s.id === selectedSprintIds[0])
                            ?.name || selectedSprintIds[0];
                    return name.length > 20 ? `${name.slice(0, 20)}...` : name;
                  })()
                : t("tasks:boardFilters.selectedCount", {
                    count: selectedSprintIds.length,
                  })}
            </span>
          }
          onClear={() => updateFilter("sprint", null)}
        />
      )}
    </div>
  );
}
