import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  FolderOpen,
  MoreHorizontal,
  UserCircle,
} from "lucide-react";
import { useState } from "react";
import WorkspaceLayout from "@/components/common/workspace-layout";
import PageTitle from "@/components/page-title";
import type { TimePeriod } from "@/fetchers/time-entry/get-my-time-logs";
import useGetEmployeeTimesheet from "@/hooks/queries/time-entry/use-get-employee-timesheet";
import useGetWorkspaceTimesheet from "@/hooks/queries/time-entry/use-get-workspace-timesheet";
import { formatDateMedium } from "@/lib/format";

type TimesheetSearch = {
  employee: string | undefined;
};

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/workspace/$workspaceId/timesheet",
)({
  validateSearch: (search: Record<string, unknown>): TimesheetSearch => ({
    employee: typeof search.employee === "string" ? search.employee : undefined,
  }),
  component: RouteComponent,
});

const MAX_ENTRIES_PER_EMPLOYEE = 3;

const PERIODS: { value: TimePeriod; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "this_week", label: "This Week" },
  { value: "this_month", label: "This Month" },
  { value: "this_year", label: "This Year" },
  { value: "custom", label: "Custom" },
];

type TimesheetEntry = {
  id: string;
  duration: number | null;
  startTime: string;
  description: string | null;
  taskId: string;
  taskTitle: string;
  taskNumber: number | null;
  projectId: string;
  projectName: string;
  projectSlug: string;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
};

type EmployeeGroup = {
  userId: string | null;
  userName: string;
  totalMinutes: number;
  entries: TimesheetEntry[];
};

type DayGroup = {
  day: string;
  totalMinutes: number;
  employees: EmployeeGroup[];
};

type ProjectGroup = {
  projectId: string;
  projectName: string;
  projectSlug: string;
  totalMinutes: number;
  days: DayGroup[];
};

function formatDuration(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return "0m";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function todayIso(): string {
  return new Date().toISOString().split("T")[0] ?? "";
}

function dayKey(startTime: string): string {
  return new Date(startTime).toISOString().split("T")[0] ?? "";
}

function formatDayLabel(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00`);
  return d
    .toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    })
    .toUpperCase();
}

function sumMinutes(entries: TimesheetEntry[]): number {
  return entries.reduce((sum, e) => sum + (e.duration ?? 0), 0);
}

/**
 * Builds the FRS hierarchy: Project -> Day -> Employee -> entries (BR-01).
 * Totals are computed across all entries so they stay correct even though the
 * UI later caps the visible entries per employee (BR-04).
 */
function groupTimesheet(entries: TimesheetEntry[]): ProjectGroup[] {
  const projectMap = new Map<
    string,
    {
      meta: Pick<TimesheetEntry, "projectId" | "projectName" | "projectSlug">;
      days: Map<string, Map<string, EmployeeGroup>>;
    }
  >();

  for (const entry of entries) {
    let project = projectMap.get(entry.projectId);
    if (!project) {
      project = {
        meta: {
          projectId: entry.projectId,
          projectName: entry.projectName,
          projectSlug: entry.projectSlug,
        },
        days: new Map(),
      };
      projectMap.set(entry.projectId, project);
    }

    const dKey = dayKey(entry.startTime);
    let day = project.days.get(dKey);
    if (!day) {
      day = new Map();
      project.days.set(dKey, day);
    }

    const uKey = entry.userId ?? "unknown";
    let employee = day.get(uKey);
    if (!employee) {
      employee = {
        userId: entry.userId,
        userName: entry.userName ?? "Unknown",
        totalMinutes: 0,
        entries: [],
      };
      day.set(uKey, employee);
    }
    employee.entries.push(entry);
  }

  const projects: ProjectGroup[] = [];

  for (const project of projectMap.values()) {
    const days: DayGroup[] = [];

    for (const [day, employeeMap] of project.days.entries()) {
      const employees = Array.from(employeeMap.values())
        .map((employee) => ({
          ...employee,
          totalMinutes: sumMinutes(employee.entries),
        }))
        .sort((a, b) => a.userName.localeCompare(b.userName));

      days.push({
        day,
        totalMinutes: employees.reduce((sum, e) => sum + e.totalMinutes, 0),
        employees,
      });
    }

    days.sort((a, b) => new Date(b.day).getTime() - new Date(a.day).getTime());

    projects.push({
      ...project.meta,
      totalMinutes: days.reduce((sum, d) => sum + d.totalMinutes, 0),
      days,
    });
  }

  return projects.sort((a, b) => a.projectName.localeCompare(b.projectName));
}

function PeriodPills({
  period,
  onChange,
}: {
  period: TimePeriod;
  onChange: (value: TimePeriod) => void;
}) {
  return (
    <div className="flex items-center gap-0.5 rounded-lg border bg-background p-1">
      {PERIODS.map((p) => (
        <button
          key={p.value}
          type="button"
          onClick={() => onChange(p.value)}
          className={`px-3 py-1 text-xs rounded-md transition-colors ${
            period === p.value
              ? "bg-primary text-primary-foreground font-medium"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex-1 px-5 py-4">
      <p className="text-xs text-muted-foreground mb-1.5">{label}</p>
      <p className="text-2xl font-bold tabular-nums">{value}</p>
    </div>
  );
}

function RouteComponent() {
  const { workspaceId } = Route.useParams();
  const { employee } = Route.useSearch();

  if (employee) {
    return (
      <EmployeeDetailView workspaceId={workspaceId} employeeId={employee} />
    );
  }

  return <TimesheetSummaryView workspaceId={workspaceId} />;
}

function TimesheetSummaryView({ workspaceId }: { workspaceId: string }) {
  const navigate = useNavigate();
  const [period, setPeriod] = useState<TimePeriod>("this_week");
  const [customFrom, setCustomFrom] = useState<string>(todayIso);
  const [customTo, setCustomTo] = useState<string>(todayIso);

  const { data, isLoading } = useGetWorkspaceTimesheet({
    workspaceId,
    period,
    from: period === "custom" ? customFrom : undefined,
    to: period === "custom" ? customTo : undefined,
  });

  const entries = (data?.entries ?? []) as TimesheetEntry[];
  const stats = data?.stats ?? {
    totalMinutes: 0,
    entriesCount: 0,
    projectsCount: 0,
    membersCount: 0,
  };
  const periodRange = data?.period;
  const projects = groupTimesheet(entries);

  function selectEmployee(userId: string | null) {
    if (!userId) return;
    navigate({ to: ".", search: { employee: userId } });
  }

  function handleTaskClick(entry: TimesheetEntry) {
    navigate({
      to: "/dashboard/workspace/$workspaceId/project/$projectId/task/$taskId",
      params: {
        workspaceId,
        projectId: entry.projectId,
        taskId: entry.taskId,
      },
    });
  }

  return (
    <>
      <PageTitle title="Timesheet" />
      <WorkspaceLayout
        title="Timesheet"
        headerActions={<PeriodPills period={period} onChange={setPeriod} />}
      >
        {isLoading ? (
          <div className="flex items-center justify-center py-16 text-muted-foreground text-sm">
            Loading...
          </div>
        ) : (
          <div className="flex flex-col gap-4 max-w-4xl px-6 pt-5 pb-8">
            {period === "custom" ? (
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={customFrom}
                  max={customTo}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="h-8 rounded-md border bg-background px-2.5 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <span className="text-sm text-muted-foreground">–</span>
                <input
                  type="date"
                  value={customTo}
                  min={customFrom}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="h-8 rounded-md border bg-background px-2.5 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
            ) : (
              periodRange && (
                <p className="text-sm text-muted-foreground">
                  {formatDateMedium(new Date(periodRange.from))} –{" "}
                  {formatDateMedium(new Date(periodRange.to))}
                </p>
              )
            )}

            <div className="rounded-lg border bg-background flex divide-x divide-border overflow-hidden">
              <StatCard
                label="Total logged"
                value={formatDuration(stats.totalMinutes)}
              />
              <StatCard label="Entries" value={stats.entriesCount} />
              <StatCard label="Projects" value={stats.projectsCount} />
              <StatCard label="Members" value={stats.membersCount} />
            </div>

            {projects.length === 0 ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
                No time entries for this period
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {projects.map((project) => (
                  <div
                    key={project.projectId}
                    className="rounded-lg border bg-background overflow-hidden"
                  >
                    <div className="flex items-center justify-between px-4 py-3 bg-muted/40 border-b">
                      <span className="flex items-center gap-2 text-sm font-semibold">
                        <FolderOpen className="h-4 w-4 text-muted-foreground" />
                        {project.projectName}
                      </span>
                      <span className="text-xs font-semibold text-primary tabular-nums">
                        {formatDuration(project.totalMinutes)}
                      </span>
                    </div>

                    {project.days.map((day) => (
                      <div key={day.day} className="border-b last:border-b-0">
                        <div className="flex items-center justify-between px-4 py-2 bg-muted/20">
                          <span className="text-[11px] font-semibold tracking-wider text-muted-foreground">
                            {formatDayLabel(day.day)}
                          </span>
                          <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                            {formatDuration(day.totalMinutes)}
                          </span>
                        </div>
                        <div className="divide-y divide-border">
                          {day.employees.map((emp) => {
                            const visible = emp.entries.slice(
                              0,
                              MAX_ENTRIES_PER_EMPLOYEE,
                            );
                            const hiddenCount =
                              emp.entries.length - visible.length;
                            return (
                              <div
                                key={`${day.day}-${emp.userId ?? "unknown"}`}
                                className="flex items-start gap-4 px-4 py-3"
                              >
                                <button
                                  type="button"
                                  disabled={!emp.userId}
                                  onClick={() => selectEmployee(emp.userId)}
                                  className="flex items-center gap-1.5 w-44 shrink-0 text-sm font-medium text-primary hover:underline disabled:text-foreground disabled:no-underline disabled:cursor-default text-left"
                                >
                                  <UserCircle className="h-4 w-4 text-muted-foreground shrink-0" />
                                  <span className="truncate">
                                    {emp.userName}
                                  </span>
                                </button>
                                <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                                  {visible.map((entry) => (
                                    <button
                                      key={entry.id}
                                      type="button"
                                      onClick={() => handleTaskClick(entry)}
                                      className="flex items-center gap-2 text-sm text-left hover:bg-muted/30 -mx-2 px-2 py-0.5 rounded transition-colors"
                                    >
                                      <span className="text-xs text-muted-foreground font-medium shrink-0 tabular-nums">
                                        {entry.projectSlug}-{entry.taskNumber}
                                      </span>
                                      <span className="truncate">
                                        {entry.taskTitle}
                                      </span>
                                      <span className="text-xs text-muted-foreground shrink-0">
                                        ({formatDuration(entry.duration)})
                                      </span>
                                    </button>
                                  ))}
                                  {hiddenCount > 0 && (
                                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                      <MoreHorizontal className="h-3.5 w-3.5" />
                                      and {hiddenCount} more issue
                                      {hiddenCount > 1 ? "s" : ""}...
                                    </span>
                                  )}
                                </div>
                                <span className="text-sm font-semibold text-foreground shrink-0 tabular-nums">
                                  {formatDuration(emp.totalMinutes)}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </WorkspaceLayout>
    </>
  );
}

function EmployeeDetailView({
  workspaceId,
  employeeId,
}: {
  workspaceId: string;
  employeeId: string;
}) {
  const navigate = useNavigate();
  const { data, isLoading } = useGetEmployeeTimesheet({
    workspaceId,
    userId: employeeId,
  });

  const entries = (data?.entries ?? []) as TimesheetEntry[];
  const stats = data?.stats ?? {
    totalMinutes: 0,
    entriesCount: 0,
    daysWorked: 0,
    avgPerDayMinutes: 0,
  };
  const employeeName = data?.user?.name ?? "Employee";

  function goBack() {
    navigate({ to: ".", search: { employee: undefined } });
  }

  function handleTaskClick(entry: TimesheetEntry) {
    navigate({
      to: "/dashboard/workspace/$workspaceId/project/$projectId/task/$taskId",
      params: {
        workspaceId,
        projectId: entry.projectId,
        taskId: entry.taskId,
      },
    });
  }

  return (
    <>
      <PageTitle title={`Timesheet · ${employeeName}`} />
      <WorkspaceLayout title="Timesheet">
        <div className="flex flex-col gap-4 max-w-3xl px-6 pt-5 pb-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={goBack}
              className="text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Back to timesheet"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div>
              <h2 className="text-lg font-bold">{employeeName}</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Full time log history (all projects, no limit)
              </p>
            </div>
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center py-16 text-muted-foreground text-sm">
              Loading...
            </div>
          ) : (
            <>
              <div className="rounded-lg border bg-background flex divide-x divide-border overflow-hidden">
                <StatCard
                  label="Total logged"
                  value={formatDuration(stats.totalMinutes)}
                />
                <StatCard label="Entries" value={stats.entriesCount} />
                <StatCard label="Days worked" value={stats.daysWorked} />
                <StatCard
                  label="Avg / day"
                  value={formatDuration(stats.avgPerDayMinutes)}
                />
              </div>

              {entries.length === 0 ? (
                <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
                  No time entries
                </div>
              ) : (
                <div className="rounded-lg border bg-background overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-2.5 bg-muted/30 border-b">
                    <span className="text-xs font-semibold tracking-wider text-muted-foreground">
                      DETAILED TIME LOG HISTORY
                    </span>
                    <span className="text-xs text-muted-foreground">
                      All projects
                    </span>
                  </div>
                  <div className="divide-y divide-border">
                    {entries.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => handleTaskClick(entry)}
                        className="w-full flex items-start gap-4 px-4 py-3 hover:bg-muted/30 transition-colors text-left"
                      >
                        <span className="text-sm font-semibold text-primary w-12 shrink-0 tabular-nums">
                          {formatDuration(entry.duration)}
                        </span>
                        <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground font-medium shrink-0 tabular-nums">
                              {entry.projectSlug}-{entry.taskNumber}
                            </span>
                            <span className="text-sm font-medium truncate">
                              {entry.taskTitle}
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {entry.projectName}
                            {entry.description ? " · " : ""}
                            {entry.description && (
                              <span className="italic">
                                {entry.description}
                              </span>
                            )}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </WorkspaceLayout>
    </>
  );
}
