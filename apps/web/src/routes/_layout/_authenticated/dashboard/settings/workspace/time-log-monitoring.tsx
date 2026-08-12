import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  createMonitoringIgnore,
  getMonitoringIgnores,
  getMonitoringPolicy,
  type MonitoringIgnore,
  type MonitoringPolicy,
  removeMonitoringIgnore,
  saveMonitoringPolicy,
} from "@/fetchers/time-log-monitoring";
import useGetFullWorkspace from "@/hooks/queries/workspace/use-get-full-workspace";
import { useWorkspacePermission } from "@/hooks/use-workspace-permission";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/settings/workspace/time-log-monitoring",
)({ component: TimeLogMonitoringSettings });

type PolicyForm = Omit<MonitoringPolicy, "id">;
type PolicyMode = "current" | "upcoming" | "create";
const today = () => new Date().toISOString().slice(0, 10);
const tomorrow = () => {
  const value = new Date();
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
};
const defaultPolicy: PolicyForm = {
  name: "Standard work week",
  timezone: "Asia/Ho_Chi_Minh",
  workingDays: [1, 2, 3, 4, 5],
  requiredMinutesPerDay: 480,
  allowedVarianceMinutes: 15,
  overLoggedThresholdMinutes: 120,
  maxEntryMinutes: 720,
  submissionDeadlineTime: "10:00",
  submissionGraceDays: 1,
  selfViewEnabled: true,
  isEnabled: true,
  effectiveFrom: today(),
  effectiveTo: null,
};
const weekdays = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 7, label: "Sun" },
];

function TimeLogMonitoringSettings() {
  const { workspace, role } = useWorkspacePermission();
  const workspaceId = workspace?.id;
  const queryClient = useQueryClient();
  const [form, setForm] = useState<PolicyForm>(defaultPolicy);
  const [editingPolicyId, setEditingPolicyId] = useState<string | null>(null);
  const [policyMode, setPolicyMode] = useState<PolicyMode>("create");
  const [ignoreOpen, setIgnoreOpen] = useState(false);
  const [ignoreUserId, setIgnoreUserId] = useState("");
  const [ignoreReason, setIgnoreReason] = useState("");
  const [ignoreFrom, setIgnoreFrom] = useState(today());
  const [pendingRemoveIgnore, setPendingRemoveIgnore] =
    useState<MonitoringIgnore | null>(null);
  const policy = useQuery({
    queryKey: ["time-log-monitoring", "policy", workspaceId],
    queryFn: () => getMonitoringPolicy(workspaceId as string),
    enabled: Boolean(workspaceId),
  });
  const ignores = useQuery({
    queryKey: ["time-log-monitoring", "ignores", workspaceId],
    queryFn: () => getMonitoringIgnores(workspaceId as string),
    enabled: Boolean(workspaceId),
  });
  const fullWorkspace = useGetFullWorkspace({ workspaceId });

  useEffect(() => {
    if (policy.data?.upcoming) {
      const { id, ...upcoming } = policy.data.upcoming;
      setEditingPolicyId(id);
      setPolicyMode("upcoming");
      setForm(upcoming);
      return;
    }
    setEditingPolicyId(null);
    if (policy.data?.current) {
      const { id: _id, ...current } = policy.data.current;
      setPolicyMode("current");
      setForm(current);
      return;
    }
    if (policy.data) {
      setPolicyMode("create");
      setForm({ ...defaultPolicy, effectiveFrom: today() });
    }
  }, [policy.data]);

  const members = useMemo(() => {
    const rows = (fullWorkspace.data?.members ?? []) as Array<{
      userId?: string;
      role: string;
      user: { id: string; name: string; email: string };
    }>;
    return rows.filter((member) => {
      if (role === "owner") return true;
      return member.role === "member";
    });
  }, [fullWorkspace.data?.members, role]);
  const memberOptions = useMemo(
    () =>
      members.map((member) => ({
        value: member.user.id,
        label: `${member.user.name} (${member.user.email})`,
      })),
    [members],
  );
  const selectedIgnoreMember = memberOptions.find(
    (member) => member.value === ignoreUserId,
  );

  const save = useMutation({
    mutationFn: () =>
      saveMonitoringPolicy(
        workspaceId as string,
        form,
        editingPolicyId ?? undefined,
      ),
    onSuccess: async () => {
      toast.success(
        editingPolicyId
          ? "Scheduled monitoring policy updated"
          : "Monitoring policy saved",
      );
      await queryClient.invalidateQueries({
        queryKey: ["time-log-monitoring", "policy", workspaceId],
      });
    },
    onError: (error) => toast.error(error.message),
  });
  const addIgnore = useMutation({
    mutationFn: () =>
      createMonitoringIgnore(workspaceId as string, {
        userId: ignoreUserId,
        reason: ignoreReason,
        effectiveFrom: ignoreFrom,
      }),
    onSuccess: async () => {
      setIgnoreOpen(false);
      setIgnoreUserId("");
      setIgnoreReason("");
      toast.success("Member added to ignore list");
      await queryClient.invalidateQueries({
        queryKey: ["time-log-monitoring", "ignores", workspaceId],
      });
      await queryClient.invalidateQueries({
        queryKey: ["time-log-monitoring", "overview", workspaceId],
      });
    },
    onError: (error) => toast.error(error.message),
  });
  const removeIgnore = useMutation({
    mutationFn: (ignoreId: string) =>
      removeMonitoringIgnore(workspaceId as string, ignoreId),
    onSuccess: async () => {
      setPendingRemoveIgnore(null);
      toast.success("Member removed from ignore list");
      await queryClient.invalidateQueries({
        queryKey: ["time-log-monitoring", "ignores", workspaceId],
      });
      await queryClient.invalidateQueries({
        queryKey: ["time-log-monitoring", "overview", workspaceId],
      });
    },
    onError: (error) => toast.error(error.message),
  });

  const startNewPolicyVersion = () => {
    const current = policy.data?.current;
    if (!current) return;
    const { id: _id, ...values } = current;
    setEditingPolicyId(null);
    setPolicyMode("create");
    setForm({ ...values, effectiveFrom: tomorrow(), effectiveTo: null });
  };

  const cancelNewPolicyVersion = () => {
    const current = policy.data?.current;
    if (!current) return;
    const { id: _id, ...values } = current;
    setEditingPolicyId(null);
    setPolicyMode("current");
    setForm(values);
  };

  const policyReadOnly = policyMode === "current";

  if (role && role !== "owner" && role !== "admin")
    return (
      <div className="p-6 text-sm text-muted-foreground">
        Only owners and admins can manage monitoring.
      </div>
    );

  const numberField = (
    key: keyof PolicyForm,
    label: string,
    description: string,
  ) => (
    <Field>
      <FieldLabel htmlFor={`policy-${key}`}>{label}</FieldLabel>
      <Input
        id={`policy-${key}`}
        type="number"
        min={0}
        disabled={policyReadOnly}
        value={String(form[key])}
        onChange={(event) =>
          setForm((value) => ({ ...value, [key]: Number(event.target.value) }))
        }
      />
      <FieldDescription>{description}</FieldDescription>
    </Field>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <ShieldCheck className="size-5" /> Time Log Monitoring
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Configure compliance rules and people excluded from evaluation.
        </p>
      </div>

      <section className="space-y-5 rounded-xl border p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold">Policy</h2>
            <p className="text-xs text-muted-foreground">
              {policyMode === "current"
                ? "This is the policy currently in effect. Create a new version to change its rules without rewriting history."
                : editingPolicyId
                  ? "This scheduled policy has not taken effect yet, so it can be updated safely."
                  : policy.data?.current
                    ? "Saving creates a new effective-dated version and queues recalculation."
                    : "The first policy can start today and will queue recalculation automatically."}
            </p>
          </div>
          <Switch
            checked={form.isEnabled}
            disabled={policyReadOnly}
            onCheckedChange={(checked) =>
              setForm((value) => ({ ...value, isEnabled: checked }))
            }
            aria-label="Enable policy"
          />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="policy-name">Policy name</FieldLabel>
            <Input
              id="policy-name"
              value={form.name}
              disabled={policyReadOnly}
              onChange={(event) =>
                setForm((value) => ({ ...value, name: event.target.value }))
              }
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="policy-timezone">Timezone</FieldLabel>
            <Input
              id="policy-timezone"
              value={form.timezone}
              disabled={policyReadOnly}
              onChange={(event) =>
                setForm((value) => ({ ...value, timezone: event.target.value }))
              }
            />
            <FieldDescription>
              IANA timezone, for example Asia/Ho_Chi_Minh.
            </FieldDescription>
          </Field>
          {numberField(
            "requiredMinutesPerDay",
            "Required minutes per day",
            "480 minutes equals an 8-hour workday.",
          )}
          {numberField(
            "allowedVarianceMinutes",
            "Allowed variance",
            "A day within this tolerance is complete.",
          )}
          {numberField(
            "overLoggedThresholdMinutes",
            "Over-logged threshold",
            "Minutes beyond the daily requirement before flagging over-logged.",
          )}
          {numberField(
            "maxEntryMinutes",
            "Maximum single entry",
            "Entries above this duration receive an anomaly flag.",
          )}
          <Field>
            <FieldLabel htmlFor="policy-deadline">
              Submission deadline
            </FieldLabel>
            <Input
              id="policy-deadline"
              type="time"
              value={form.submissionDeadlineTime}
              disabled={policyReadOnly}
              onChange={(event) =>
                setForm((value) => ({
                  ...value,
                  submissionDeadlineTime: event.target.value,
                }))
              }
            />
          </Field>
          {numberField(
            "submissionGraceDays",
            "Grace working days",
            "Missing and under-logged statuses appear after this grace period.",
          )}
          <Field>
            <FieldLabel htmlFor="policy-effective">Effective from</FieldLabel>
            <Input
              id="policy-effective"
              type="date"
              min={today()}
              value={form.effectiveFrom}
              disabled={policyReadOnly}
              onChange={(event) =>
                setForm((value) => ({
                  ...value,
                  effectiveFrom: event.target.value,
                }))
              }
            />
            {!policyReadOnly && (
              <FieldDescription>
                A new or scheduled policy cannot start before today.
              </FieldDescription>
            )}
          </Field>
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <p className="text-sm font-medium">Allow self view</p>
              <p className="text-xs text-muted-foreground">
                Members can inspect their own compliance results.
              </p>
            </div>
            <Switch
              checked={form.selfViewEnabled}
              disabled={policyReadOnly}
              onCheckedChange={(checked) =>
                setForm((value) => ({ ...value, selfViewEnabled: checked }))
              }
              aria-label="Allow member self view"
            />
          </div>
        </div>
        <Field>
          <FieldLabel>Working days</FieldLabel>
          <div className="flex flex-wrap gap-2">
            {weekdays.map((day) => (
              <Button
                key={day.value}
                type="button"
                size="sm"
                variant={
                  form.workingDays.includes(day.value) ? "secondary" : "outline"
                }
                disabled={policyReadOnly}
                onClick={() =>
                  setForm((value) => ({
                    ...value,
                    workingDays: value.workingDays.includes(day.value)
                      ? value.workingDays.filter((item) => item !== day.value)
                      : [...value.workingDays, day.value].sort(),
                  }))
                }
              >
                {day.label}
              </Button>
            ))}
          </div>
        </Field>
        <div className="flex justify-end gap-2">
          {policyMode === "current" ? (
            <Button type="button" onClick={startNewPolicyVersion}>
              Create new version
            </Button>
          ) : (
            <>
              {policy.data?.current && !editingPolicyId && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={cancelNewPolicyVersion}
                >
                  Cancel
                </Button>
              )}
              <Button
                type="button"
                onClick={() => save.mutate()}
                disabled={
                  save.isPending || !form.name || form.workingDays.length === 0
                }
              >
                {save.isPending
                  ? "Saving…"
                  : editingPolicyId
                    ? "Update scheduled policy"
                    : "Save policy"}
              </Button>
            </>
          )}
        </div>
      </section>

      <section className="space-y-4 rounded-xl border p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold">Ignore list</h2>
            <p className="text-xs text-muted-foreground">
              Ignored members keep their raw time entries but are excluded from
              compliance checks.
            </p>
          </div>
          <Dialog open={ignoreOpen} onOpenChange={setIgnoreOpen}>
            <DialogTrigger
              render={<Button type="button" size="sm" variant="outline" />}
            >
              <Plus /> Add member
            </DialogTrigger>
            <DialogPopup>
              <DialogHeader>
                <DialogTitle>Add to ignore list</DialogTitle>
                <DialogDescription>
                  Choose a member and explain why monitoring should not apply.
                </DialogDescription>
              </DialogHeader>
              <DialogPanel className="space-y-4">
                <Field>
                  <FieldLabel htmlFor="ignore-member">Member</FieldLabel>
                  <Select
                    items={memberOptions}
                    value={selectedIgnoreMember}
                    itemToStringValue={(member) => member.value}
                    onValueChange={(member) =>
                      setIgnoreUserId(member?.value ?? "")
                    }
                  >
                    <SelectTrigger id="ignore-member">
                      <SelectValue placeholder="Select member">
                        {selectedIgnoreMember?.label}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {memberOptions.map((member) => (
                        <SelectItem key={member.value} value={member}>
                          {member.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="ignore-reason">
                    Reason (optional)
                  </FieldLabel>
                  <Textarea
                    id="ignore-reason"
                    value={ignoreReason}
                    onChange={(event) => setIgnoreReason(event.target.value)}
                    placeholder="Contractor, leave, external time system…"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="ignore-from">Effective from</FieldLabel>
                  <Input
                    id="ignore-from"
                    type="date"
                    value={ignoreFrom}
                    onChange={(event) => setIgnoreFrom(event.target.value)}
                  />
                </Field>
              </DialogPanel>
              <DialogFooter>
                <DialogClose
                  render={<Button type="button" variant="outline" />}
                >
                  Cancel
                </DialogClose>
                <Button
                  type="button"
                  onClick={() => addIgnore.mutate()}
                  disabled={!ignoreUserId || addIgnore.isPending}
                >
                  Add to ignore list
                </Button>
              </DialogFooter>
            </DialogPopup>
          </Dialog>
        </div>
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Member</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Effective period</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ignores.data?.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <div className="font-medium">{item.userName}</div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {item.userEmail}
                    </div>
                  </TableCell>
                  <TableCell className="max-w-72 whitespace-normal">
                    {item.reason || "—"}
                  </TableCell>
                  <TableCell>
                    {item.effectiveFrom} → {item.effectiveTo ?? "ongoing"}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => setPendingRemoveIgnore(item)}
                    >
                      <Trash2 aria-hidden="true" />
                      Remove
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {!ignores.isLoading && !ignores.data?.length && (
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className="h-20 text-center text-muted-foreground"
                  >
                    No ignored members.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </section>

      <AlertDialog
        open={Boolean(pendingRemoveIgnore)}
        onOpenChange={(open) => {
          if (!open && !removeIgnore.isPending) setPendingRemoveIgnore(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove member from ignore list?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingRemoveIgnore
                ? `${pendingRemoveIgnore.userName} (${pendingRemoveIgnore.userEmail}) will be monitored again. Existing compliance data will be recomputed.`
                : "This member will be monitored again."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button type="button" variant="ghost" />}>
              Cancel
            </AlertDialogClose>
            <Button
              type="button"
              variant="destructive"
              disabled={!pendingRemoveIgnore || removeIgnore.isPending}
              onClick={() =>
                pendingRemoveIgnore &&
                removeIgnore.mutate(pendingRemoveIgnore.id)
              }
            >
              {removeIgnore.isPending ? "Removing…" : "Remove"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  );
}
