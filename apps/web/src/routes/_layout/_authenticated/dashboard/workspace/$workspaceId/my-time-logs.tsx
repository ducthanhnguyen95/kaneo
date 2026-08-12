import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import WorkspaceLayout from "@/components/common/workspace-layout";
import PageTitle from "@/components/page-title";
import { MonitoringFlagBadge } from "@/components/time-log-monitoring/monitoring-flag-badge";
import { Badge } from "@/components/ui/badge";
import type { TimePeriod } from "@/fetchers/time-entry/get-my-time-logs";
import { getMyMonitoring } from "@/fetchers/time-log-monitoring";
import useGetConfig from "@/hooks/queries/config/use-get-config";
import useGetMyTimeLogs from "@/hooks/queries/time-entry/use-get-my-time-logs";
import { formatDateMedium } from "@/lib/format";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/workspace/$workspaceId/my-time-logs",
)({
  component: RouteComponent,
});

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

const PERIODS: { value: TimePeriod; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "this_week", label: "This Week" },
  { value: "this_month", label: "This Month" },
  { value: "this_year", label: "This Year" },
  { value: "custom", label: "Custom" },
];

type TimeLogEntry = {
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
};

function groupByDay(entries: TimeLogEntry[]): Map<string, TimeLogEntry[]> {
  const map = new Map<string, TimeLogEntry[]>();
  for (const entry of entries) {
    const key = new Date(entry.startTime).toISOString().split("T")[0] ?? "";
    const existing = map.get(key) ?? [];
    existing.push(entry);
    map.set(key, existing);
  }
  return map;
}

function RouteComponent() {
  const { workspaceId } = Route.useParams();
  const navigate = useNavigate();
  const [period, setPeriod] = useState<TimePeriod>("this_week");
  const [customFrom, setCustomFrom] = useState<string>(todayIso);
  const [customTo, setCustomTo] = useState<string>(todayIso);
  const { data: config } = useGetConfig();

  const { data, isLoading } = useGetMyTimeLogs({
    workspaceId,
    period,
    from: period === "custom" ? customFrom : undefined,
    to: period === "custom" ? customTo : undefined,
  });
  const compliance = useQuery({
    queryKey: [
      "time-log-monitoring",
      "me",
      workspaceId,
      period,
      customFrom,
      customTo,
    ],
    queryFn: () =>
      getMyMonitoring(
        workspaceId,
        period,
        period === "custom" ? customFrom : undefined,
        period === "custom" ? customTo : undefined,
      ),
    enabled: config?.enableTimeLogMonitoring === true,
    retry: false,
  });

  const entries: TimeLogEntry[] = data?.entries ?? [];
  const stats = data?.stats ?? {
    totalMinutes: 0,
    entriesCount: 0,
    daysWorked: 0,
    avgPerDayMinutes: 0,
  };
  const periodRange = data?.period;

  const grouped = groupByDay(entries);
  const sortedDays = Array.from(grouped.keys()).sort(
    (a, b) => new Date(b).getTime() - new Date(a).getTime(),
  );

  function formatDayLabel(dateStr: string) {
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

  function formatPeriodRange() {
    if (!periodRange) return "";
    return `${formatDateMedium(new Date(periodRange.from))} – ${formatDateMedium(new Date(periodRange.to))}`;
  }

  function handleTaskClick(entry: TimeLogEntry) {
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
      <PageTitle title="My Time Logs" />
      <WorkspaceLayout
        title="My Time Logs"
        headerActions={
          <div className="flex items-center gap-0.5 rounded-lg border bg-background p-1">
            {PERIODS.map((p) => (
              <button
                key={p.value}
                type="button"
                onClick={() => setPeriod(p.value)}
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
        }
      >
        {isLoading ? (
          <div className="flex items-center justify-center py-16 text-muted-foreground text-sm">
            Loading...
          </div>
        ) : (
          <div className="flex flex-col gap-4 max-w-3xl px-6 pt-5 pb-8">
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
                  {formatPeriodRange()}
                </p>
              )
            )}

            <div className="rounded-lg border bg-background flex divide-x divide-border overflow-hidden">
              <div className="flex-1 px-5 py-4">
                <p className="text-xs text-muted-foreground mb-1.5">
                  Total logged
                </p>
                <p className="text-2xl font-bold tabular-nums">
                  {formatDuration(stats.totalMinutes)}
                </p>
              </div>
              <div className="flex-1 px-5 py-4">
                <p className="text-xs text-muted-foreground mb-1.5">Entries</p>
                <p className="text-2xl font-bold tabular-nums">
                  {stats.entriesCount}
                </p>
              </div>
              <div className="flex-1 px-5 py-4">
                <p className="text-xs text-muted-foreground mb-1.5">
                  Days worked
                </p>
                <p className="text-2xl font-bold tabular-nums">
                  {stats.daysWorked}
                </p>
              </div>
              <div className="flex-1 px-5 py-4">
                <p className="text-xs text-muted-foreground mb-1.5">
                  Avg / day
                </p>
                <p className="text-2xl font-bold tabular-nums">
                  {formatDuration(stats.avgPerDayMinutes)}
                </p>
              </div>
            </div>

            {compliance.data?.configured && (
              <div className="rounded-lg border bg-background p-4">
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">
                      Your compliance status
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Missing days can still be completed with a late time log.
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-end gap-1.5">
                    <Badge
                      variant={
                        compliance.data.days.some(
                          (day) => day.status === "missing",
                        )
                          ? "error"
                          : "success"
                      }
                    >
                      {
                        compliance.data.days.filter(
                          (day) => day.status === "missing",
                        ).length
                      }{" "}
                      missing
                    </Badge>
                    {compliance.data.days.some((day) =>
                      day.flags.includes("late_submission"),
                    ) && (
                      <Badge variant="warning">
                        {
                          compliance.data.days.filter((day) =>
                            day.flags.includes("late_submission"),
                          ).length
                        }{" "}
                        late submissions
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {compliance.data.days.slice(0, 10).map((day) => (
                    <div
                      key={day.id}
                      className="rounded-md border px-2.5 py-2 text-xs"
                    >
                      <span className="font-medium">{day.localDate}</span>
                      <span className="ml-2 text-muted-foreground">
                        {formatDuration(day.loggedMinutes)} /{" "}
                        {formatDuration(day.expectedMinutes)}
                      </span>
                      {day.flags.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {day.flags.map((flag) => (
                            <MonitoringFlagBadge key={flag} flag={flag} />
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {entries.length === 0 ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
                No time entries for this period
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {sortedDays.map((day) => {
                  const dayEntries = grouped.get(day) ?? [];
                  const dayTotal = dayEntries.reduce(
                    (sum, e) => sum + (e.duration ?? 0),
                    0,
                  );
                  return (
                    <div
                      key={day}
                      className="rounded-lg border bg-background overflow-hidden"
                    >
                      <div className="flex items-center justify-between px-4 py-2.5 bg-muted/30">
                        <span className="text-xs font-semibold tracking-wider text-muted-foreground">
                          {formatDayLabel(day)}
                        </span>
                        <span className="text-xs font-semibold text-primary tabular-nums">
                          {formatDuration(dayTotal)}
                        </span>
                      </div>
                      <div className="divide-y divide-border">
                        {dayEntries.map((entry) => (
                          <button
                            key={entry.id}
                            type="button"
                            className="w-full flex items-center gap-4 px-4 py-3 hover:bg-muted/30 transition-colors text-left"
                            onClick={() => handleTaskClick(entry)}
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
                  );
                })}
              </div>
            )}
          </div>
        )}
      </WorkspaceLayout>
    </>
  );
}
