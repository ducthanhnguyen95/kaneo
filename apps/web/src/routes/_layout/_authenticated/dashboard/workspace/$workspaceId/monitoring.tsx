import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import WorkspaceLayout from "@/components/common/workspace-layout";
import PageTitle from "@/components/page-title";
import { MonitoringFlagBadge } from "@/components/time-log-monitoring/monitoring-flag-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  getMemberMonitoring,
  getMonitoringOverview,
  type MonitoringStatus,
  recomputeMonitoring,
} from "@/fetchers/time-log-monitoring";
import useGetTeams from "@/hooks/queries/team/use-get-teams";
import { useWorkspacePermission } from "@/hooks/use-workspace-permission";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/workspace/$workspaceId/monitoring",
)({ component: MonitoringPage });

const periods = [
  { value: "today", label: "Today" },
  { value: "this_week", label: "This week" },
  { value: "this_month", label: "This month" },
  { value: "custom", label: "Custom" },
] as const;

const statusLabel: Record<MonitoringStatus, string> = {
  not_due: "Not due",
  missing: "Missing",
  under_logged: "Under logged",
  complete: "Complete",
  over_logged: "Over logged",
  non_working_day: "Non-working day",
};

function minutes(value: number) {
  const absolute = Math.abs(value);
  const text = `${Math.floor(absolute / 60)}h ${absolute % 60}m`;
  return value < 0 ? `-${text}` : text;
}

function formatLocalDate(value: string) {
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

function StatusBadge({ status }: { status: MonitoringStatus }) {
  const variant =
    status === "complete"
      ? "success"
      : status === "missing"
        ? "destructive"
        : "secondary";
  return <Badge variant={variant}>{statusLabel[status]}</Badge>;
}

function StatCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: number | string;
  icon: ReactNode;
}) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="mb-2 flex items-center justify-between text-muted-foreground">
        <span className="text-xs">{label}</span>
        {icon}
      </div>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function MonitoringPage() {
  const { workspaceId } = Route.useParams();
  const { role } = useWorkspacePermission();
  const queryClient = useQueryClient();
  const [period, setPeriod] =
    useState<(typeof periods)[number]["value"]>("this_week");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [status, setStatus] = useState("all");
  const [teamId, setTeamId] = useState("all");
  const [search, setSearch] = useState("");
  const [customFrom, setCustomFrom] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [customTo, setCustomTo] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const teams = useGetTeams({ workspaceId });
  const overview = useQuery({
    queryKey: [
      "time-log-monitoring",
      "overview",
      workspaceId,
      period,
      status,
      teamId,
      search,
      customFrom,
      customTo,
    ],
    queryFn: () =>
      getMonitoringOverview(workspaceId, {
        period,
        from: period === "custom" ? customFrom : undefined,
        to: period === "custom" ? customTo : undefined,
        status: status === "all" ? undefined : status,
        teamId: teamId === "all" ? undefined : teamId,
        search: search.trim() || undefined,
      }),
    enabled: role === "owner" || role === "admin",
  });
  const member = useQuery({
    queryKey: [
      "time-log-monitoring",
      "member",
      workspaceId,
      selectedUserId,
      period,
      customFrom,
      customTo,
    ],
    queryFn: () =>
      getMemberMonitoring(
        workspaceId,
        selectedUserId as string,
        period,
        period === "custom" ? customFrom : undefined,
        period === "custom" ? customTo : undefined,
      ),
    enabled: Boolean(selectedUserId),
  });
  const recompute = useMutation({
    mutationFn: () => {
      const today = new Date().toISOString().slice(0, 10);
      const from = overview.data?.from ?? today;
      return recomputeMonitoring(workspaceId, from, overview.data?.to ?? today);
    },
    onSuccess: async () => {
      toast.success("Compliance recompute has been queued");
      await queryClient.invalidateQueries({
        queryKey: ["time-log-monitoring", "overview", workspaceId],
      });
    },
    onError: (error) => toast.error(error.message),
  });

  if (role && role !== "owner" && role !== "admin") {
    return (
      <WorkspaceLayout title="Time Log Monitoring">
        <div className="p-6 text-sm text-muted-foreground">
          Only workspace owners and admins can view monitoring.
        </div>
      </WorkspaceLayout>
    );
  }

  const totals = overview.data?.totals ?? {};
  return (
    <WorkspaceLayout
      title="Time Log Monitoring"
      headerActions={
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => recompute.mutate()}
          disabled={recompute.isPending || !overview.data?.configured}
        >
          <RefreshCw className={recompute.isPending ? "animate-spin" : ""} />{" "}
          Recompute
        </Button>
      }
    >
      <PageTitle title="Time Log Monitoring" />
      <div className="space-y-5 p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">Time-log compliance</h1>
            <p className="text-sm text-muted-foreground">
              Missing days remain editable; late entries automatically
              recalculate compliance.
            </p>
          </div>
          <div className="flex rounded-lg border bg-background p-1">
            {periods.map((item) => (
              <Button
                key={item.value}
                type="button"
                size="sm"
                variant={period === item.value ? "secondary" : "ghost"}
                onClick={() => setPeriod(item.value)}
              >
                {item.label}
              </Button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-[1fr_12rem_12rem]">
          <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search member name or email"
            aria-label="Search members"
          />
          <Select
            items={[
              { value: "all", label: "All statuses" },
              ...Object.entries(statusLabel).map(([value, label]) => ({
                value,
                label,
              })),
            ]}
            value={status}
            onValueChange={(value) => value && setStatus(value)}
          >
            <SelectTrigger>
              <SelectValue placeholder="All statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {Object.entries(statusLabel).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            items={[
              { value: "all", label: "All teams" },
              ...(teams.data ?? []).map((team) => ({
                value: team.id,
                label: team.name,
              })),
            ]}
            value={teamId}
            onValueChange={(value) => value && setTeamId(value)}
          >
            <SelectTrigger>
              <SelectValue placeholder="All teams" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All teams</SelectItem>
              {teams.data?.map((team) => (
                <SelectItem key={team.id} value={team.id}>
                  {team.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {period === "custom" && (
          <div className="flex items-center gap-2">
            <Input
              className="w-44"
              type="date"
              value={customFrom}
              max={customTo}
              onChange={(event) => setCustomFrom(event.target.value)}
              aria-label="Monitoring start date"
            />
            <span className="text-sm text-muted-foreground">to</span>
            <Input
              className="w-44"
              type="date"
              value={customTo}
              min={customFrom}
              onChange={(event) => setCustomTo(event.target.value)}
              aria-label="Monitoring end date"
            />
          </div>
        )}

        {!overview.isLoading && !overview.data?.configured ? (
          <div className="rounded-xl border border-dashed p-8 text-center">
            <p className="font-medium">Monitoring policy is not configured</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Create a policy in Workspace settings before running compliance
              checks.
            </p>
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <StatCard
                label="Monitored members"
                value={overview.data?.members.length ?? 0}
                icon={<CheckCircle2 className="size-4 text-primary" />}
              />
              <StatCard
                label="Missing days"
                value={totals.missing ?? 0}
                icon={<XCircle className="size-4 text-destructive" />}
              />
              <StatCard
                label="Under logged"
                value={totals.under_logged ?? 0}
                icon={<Clock3 className="size-4 text-amber-500" />}
              />
              <StatCard
                label="Complete days"
                value={totals.complete ?? 0}
                icon={<CheckCircle2 className="size-4 text-emerald-500" />}
              />
              <StatCard
                label="Over logged"
                value={totals.over_logged ?? 0}
                icon={<AlertTriangle className="size-4 text-orange-500" />}
              />
              <StatCard
                label="Ignored members"
                value={overview.data?.ignoredMembers?.length ?? 0}
                icon={
                  <AlertTriangle className="size-4 text-muted-foreground" />
                }
              />
            </div>

            <div className="overflow-hidden rounded-xl border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Member</TableHead>
                    <TableHead>Logged / expected</TableHead>
                    <TableHead>Gap</TableHead>
                    <TableHead>Missing</TableHead>
                    <TableHead>Under</TableHead>
                    <TableHead>Anomalies</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {overview.data?.members.map((item) => (
                    <TableRow
                      key={item.userId}
                      className="cursor-pointer"
                      onClick={() => setSelectedUserId(item.userId)}
                    >
                      <TableCell>
                        <div className="font-medium">{item.userName}</div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {item.userEmail}
                        </div>
                      </TableCell>
                      <TableCell>
                        {minutes(item.loggedMinutes)} /{" "}
                        {minutes(item.expectedMinutes)}
                      </TableCell>
                      <TableCell
                        className={
                          item.gapMinutes > 0
                            ? "text-destructive"
                            : "text-emerald-600"
                        }
                      >
                        {minutes(item.gapMinutes)}
                      </TableCell>
                      <TableCell>{item.missingDays}</TableCell>
                      <TableCell>{item.underLoggedDays}</TableCell>
                      <TableCell>{item.anomalyDays}</TableCell>
                    </TableRow>
                  ))}
                  {!overview.isLoading && !overview.data?.members.length && (
                    <TableRow>
                      <TableCell
                        colSpan={6}
                        className="h-24 text-center text-muted-foreground"
                      >
                        No compliance results for this period.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
            {Boolean(overview.data?.ignoredMembers?.length) && (
              <div className="rounded-xl border border-dashed p-4">
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Excluded from monitoring
                </p>
                <div className="flex flex-wrap gap-2">
                  {overview.data?.ignoredMembers?.map((item) => (
                    <Badge key={item.id} variant="outline">
                      {item.userName} ({item.userEmail})
                      {item.reason ? ` · ${item.reason}` : ""}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <Dialog
        open={Boolean(selectedUserId)}
        onOpenChange={(open) => !open && setSelectedUserId(null)}
      >
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>
              {member.data?.member?.name ?? "Member compliance"}
            </DialogTitle>
            <DialogDescription>
              Daily status and anomaly flags for the selected period.
            </DialogDescription>
          </DialogHeader>
          <DialogPanel className="space-y-2">
            {member.data?.days.map((day) => (
              <div key={day.id} className="rounded-lg border p-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium">
                      {formatLocalDate(day.localDate)}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {minutes(day.loggedMinutes)} /{" "}
                      {minutes(day.expectedMinutes)} · {day.entriesCount}{" "}
                      entries
                    </p>
                    {day.flags.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {day.flags.map((flag) => (
                          <MonitoringFlagBadge key={flag} flag={flag} />
                        ))}
                      </div>
                    )}
                  </div>
                  <StatusBadge status={day.status} />
                </div>
                {day.entries.length > 0 && (
                  <div className="mt-3 space-y-1 border-t pt-2">
                    {day.entries.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-3 text-xs"
                      >
                        <span className="min-w-0 truncate text-muted-foreground">
                          {entry.projectSlug}-{entry.taskNumber} ·{" "}
                          {entry.taskTitle}
                        </span>
                        <span className="shrink-0 font-medium">
                          {minutes(entry.duration ?? 0)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {!member.isLoading && !member.data?.days.length && (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No evaluated days.
              </p>
            )}
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </WorkspaceLayout>
  );
}
