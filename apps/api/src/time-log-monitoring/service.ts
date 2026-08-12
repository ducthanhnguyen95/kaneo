import { createId } from "@paralleldrive/cuid2";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lt,
  lte,
  or,
} from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../database";
import {
  projectTable,
  taskTable,
  teamMemberTable,
  teamTable,
  timeEntryTable,
  timeLogDailySummaryTable,
  timeLogMonitoringIgnoreTable,
  timeLogMonitoringPolicyTable,
  timeLogMonitoringRunTable,
  userTable,
  workspaceUserTable,
} from "../database/schema";
import { publishEvent } from "../events";
import { getWorkspaceRole } from "../utils/validate-workspace-access";
import {
  addLocalDays,
  defaultPeriodRange,
  formatLocalDate,
  isValidLocalDate,
  utcBoundsForLocalDate,
} from "./date-utils";
import { recomputeWorkspaceRange } from "./engine";
import { listPolicies, validatePolicyInput } from "./policy-service";
import {
  isScheduledPolicyEditable,
  resolvePolicyVersions,
} from "./policy-versioning";
import type { MonitoringPolicy } from "./types";

type PolicyInput = Omit<MonitoringPolicy, "id" | "workspaceId">;
type SavePolicyInput = PolicyInput & { id?: string };

export async function getMonitoringPolicy(
  workspaceId: string,
  now = new Date(),
) {
  const policies = await listPolicies(workspaceId);
  const latest = policies[policies.length - 1];
  const today = latest ? formatLocalDate(now, latest.timezone) : null;
  const resolved = today
    ? resolvePolicyVersions(policies, today)
    : { current: null, upcoming: null };
  return {
    current: resolved.current,
    upcoming: resolved.upcoming,
    versions: policies,
  };
}

export async function saveMonitoringPolicy({
  workspaceId,
  actorId,
  input,
}: {
  workspaceId: string;
  actorId: string;
  input: SavePolicyInput;
}) {
  const { id: policyId, ...policyInput } = input;
  validatePolicyInput(policyInput);
  const today = formatLocalDate(new Date(), policyInput.timezone);
  if (policyInput.effectiveFrom < today) {
    throw new HTTPException(400, {
      message:
        "Policy effective date cannot be in the past; use recompute for history",
    });
  }

  const saved = await db.transaction(async (tx) => {
    const existing = await tx
      .select()
      .from(timeLogMonitoringPolicyTable)
      .where(eq(timeLogMonitoringPolicyTable.workspaceId, workspaceId))
      .orderBy(asc(timeLogMonitoringPolicyTable.effectiveFrom));

    if (policyId) {
      const scheduledPolicy = existing.find((row) => row.id === policyId);
      if (!scheduledPolicy) {
        throw new HTTPException(404, {
          message: "Scheduled policy not found in this workspace",
        });
      }
      const [referencedSummary] = await tx
        .select({ id: timeLogDailySummaryTable.id })
        .from(timeLogDailySummaryTable)
        .where(eq(timeLogDailySummaryTable.policyId, scheduledPolicy.id))
        .limit(1);
      if (
        !isScheduledPolicyEditable(
          scheduledPolicy,
          today,
          Boolean(referencedSummary),
        )
      ) {
        throw new HTTPException(409, {
          message:
            scheduledPolicy.effectiveFrom <= today
              ? "A policy that is already effective cannot be edited; create a new version instead"
              : "This scheduled policy already has compliance results and cannot be edited",
        });
      }
      const otherPolicies = existing.filter((row) => row.id !== policyId);
      if (
        otherPolicies.some(
          (row) => row.effectiveFrom >= policyInput.effectiveFrom,
        )
      ) {
        throw new HTTPException(409, {
          message: "The updated effective date overlaps another policy version",
        });
      }
      const predecessor = otherPolicies[otherPolicies.length - 1];
      if (predecessor) {
        await tx
          .update(timeLogMonitoringPolicyTable)
          .set({
            effectiveTo: addLocalDays(policyInput.effectiveFrom, -1),
            updatedAt: new Date(),
          })
          .where(eq(timeLogMonitoringPolicyTable.id, predecessor.id));
      }
      const [updated] = await tx
        .update(timeLogMonitoringPolicyTable)
        .set({ ...policyInput, updatedAt: new Date() })
        .where(eq(timeLogMonitoringPolicyTable.id, scheduledPolicy.id))
        .returning();
      return {
        row: updated,
        action: "updated" as const,
        oldData: scheduledPolicy,
      };
    }

    const sameDate = existing.find(
      (row) => row.effectiveFrom === policyInput.effectiveFrom,
    );
    if (sameDate) {
      throw new HTTPException(409, {
        message: "A policy version already starts on this date",
      });
    }
    if (existing.some((row) => row.effectiveFrom > policyInput.effectiveFrom)) {
      throw new HTTPException(409, {
        message: "A future policy already exists after this effective date",
      });
    }
    const predecessor = existing[existing.length - 1];
    if (
      predecessor &&
      (!predecessor.effectiveTo ||
        predecessor.effectiveTo >= policyInput.effectiveFrom)
    ) {
      await tx
        .update(timeLogMonitoringPolicyTable)
        .set({
          effectiveTo: addLocalDays(policyInput.effectiveFrom, -1),
          updatedAt: new Date(),
        })
        .where(eq(timeLogMonitoringPolicyTable.id, predecessor.id));
    }
    const [row] = await tx
      .insert(timeLogMonitoringPolicyTable)
      .values({ ...policyInput, workspaceId, createdByUserId: actorId })
      .returning();
    return { row, action: "created" as const, oldData: null };
  });

  if (!saved.row)
    throw new HTTPException(500, { message: "Failed to save policy" });
  await publishEvent(`time_log_policy.${saved.action}`, {
    workspaceId,
    userId: actorId,
    entityId: saved.row.id,
    entityName: saved.row.name,
    oldData: saved.oldData,
    newData: saved.row,
    snapshot: saved.row,
  });
  if (saved.row.effectiveFrom <= today) {
    void queueMonitoringRun({
      workspaceId,
      fromDate: saved.row.effectiveFrom,
      toDate:
        saved.row.effectiveTo && saved.row.effectiveTo < today
          ? saved.row.effectiveTo
          : today,
      actorId,
      triggerType: "policy_change",
    }).catch((error) => {
      console.error("Failed to queue policy-change recompute:", error);
    });
  }
  return saved.row;
}

export async function listMonitoringIgnores(workspaceId: string) {
  return db
    .select({
      id: timeLogMonitoringIgnoreTable.id,
      userId: timeLogMonitoringIgnoreTable.userId,
      userName: userTable.name,
      userEmail: userTable.email,
      reason: timeLogMonitoringIgnoreTable.reason,
      effectiveFrom: timeLogMonitoringIgnoreTable.effectiveFrom,
      effectiveTo: timeLogMonitoringIgnoreTable.effectiveTo,
      createdAt: timeLogMonitoringIgnoreTable.createdAt,
    })
    .from(timeLogMonitoringIgnoreTable)
    .innerJoin(userTable, eq(timeLogMonitoringIgnoreTable.userId, userTable.id))
    .where(eq(timeLogMonitoringIgnoreTable.workspaceId, workspaceId))
    .orderBy(desc(timeLogMonitoringIgnoreTable.createdAt));
}

async function assertCanIgnore({
  workspaceId,
  actorId,
  targetUserId,
}: {
  workspaceId: string;
  actorId: string;
  targetUserId: string;
}) {
  const actorRole = await getWorkspaceRole(actorId, workspaceId);
  const targetRole = await getWorkspaceRole(targetUserId, workspaceId);
  if (!targetRole)
    throw new HTTPException(404, { message: "Workspace member not found" });
  if (
    actorRole === "admin" &&
    (targetUserId === actorId || targetRole !== "member")
  ) {
    throw new HTTPException(403, {
      message: "Admins can only ignore workspace members other than themselves",
    });
  }
}

export async function createMonitoringIgnore({
  workspaceId,
  actorId,
  userId,
  reason,
  effectiveFrom,
  effectiveTo,
}: {
  workspaceId: string;
  actorId: string;
  userId: string;
  reason?: string;
  effectiveFrom: string;
  effectiveTo?: string;
}) {
  await assertCanIgnore({ workspaceId, actorId, targetUserId: userId });
  if (
    !isValidLocalDate(effectiveFrom) ||
    (effectiveTo && !isValidLocalDate(effectiveTo)) ||
    (effectiveTo && effectiveTo < effectiveFrom)
  ) {
    throw new HTTPException(400, {
      message: "Invalid ignore period or reason",
    });
  }
  const [overlap] = await db
    .select({ id: timeLogMonitoringIgnoreTable.id })
    .from(timeLogMonitoringIgnoreTable)
    .where(
      and(
        eq(timeLogMonitoringIgnoreTable.workspaceId, workspaceId),
        eq(timeLogMonitoringIgnoreTable.userId, userId),
        lte(
          timeLogMonitoringIgnoreTable.effectiveFrom,
          effectiveTo ?? "9999-12-31",
        ),
        or(
          isNull(timeLogMonitoringIgnoreTable.effectiveTo),
          gte(timeLogMonitoringIgnoreTable.effectiveTo, effectiveFrom),
        ),
      ),
    )
    .limit(1);
  if (overlap)
    throw new HTTPException(409, { message: "Ignore periods cannot overlap" });

  const [created] = await db
    .insert(timeLogMonitoringIgnoreTable)
    .values({
      id: createId(),
      workspaceId,
      userId,
      reason: reason?.trim() ?? "",
      effectiveFrom,
      effectiveTo: effectiveTo ?? null,
      createdByUserId: actorId,
    })
    .returning();
  if (!created)
    throw new HTTPException(500, { message: "Failed to add ignore entry" });
  await publishEvent("time_log_ignore.created", {
    workspaceId,
    userId: actorId,
    entityId: created.id,
    entityName: userId,
    snapshot: created,
  });
  const policies = await listPolicies(workspaceId);
  const timezone = policies[policies.length - 1]?.timezone ?? "UTC";
  const today = formatLocalDate(new Date(), timezone);
  const recomputeFrom = effectiveFrom < today ? today : effectiveFrom;
  const recomputeTo = effectiveTo && effectiveTo < today ? effectiveTo : today;
  if (recomputeFrom <= recomputeTo) {
    await recomputeWorkspaceRange({
      workspaceId,
      fromDate: recomputeFrom,
      toDate: recomputeTo,
      userIds: [userId],
    });
  }
  return created;
}

export async function removeMonitoringIgnore({
  workspaceId,
  actorId,
  ignoreId,
}: {
  workspaceId: string;
  actorId: string;
  ignoreId: string;
}) {
  const [existing] = await db
    .select()
    .from(timeLogMonitoringIgnoreTable)
    .where(
      and(
        eq(timeLogMonitoringIgnoreTable.id, ignoreId),
        eq(timeLogMonitoringIgnoreTable.workspaceId, workspaceId),
      ),
    )
    .limit(1);
  if (!existing)
    throw new HTTPException(404, { message: "Ignore entry not found" });

  await assertCanIgnore({
    workspaceId,
    actorId,
    targetUserId: existing.userId,
  });

  const [removed] = await db
    .delete(timeLogMonitoringIgnoreTable)
    .where(eq(timeLogMonitoringIgnoreTable.id, ignoreId))
    .returning();
  if (!removed)
    throw new HTTPException(500, { message: "Failed to remove ignore entry" });

  await publishEvent("time_log_ignore.removed", {
    workspaceId,
    userId: actorId,
    entityId: ignoreId,
    entityName: existing.userId,
    snapshot: existing,
  });

  const policies = await listPolicies(workspaceId);
  const timezone = policies[policies.length - 1]?.timezone ?? "UTC";
  const today = formatLocalDate(new Date(), timezone);
  const recomputeTo =
    existing.effectiveTo && existing.effectiveTo < today
      ? existing.effectiveTo
      : today;
  if (existing.effectiveFrom <= recomputeTo) {
    await recomputeWorkspaceRange({
      workspaceId,
      fromDate: existing.effectiveFrom,
      toDate: recomputeTo,
      userIds: [existing.userId],
    });
  }

  return removed;
}

export async function endMonitoringIgnore({
  workspaceId,
  actorId,
  ignoreId,
  effectiveTo,
}: {
  workspaceId: string;
  actorId: string;
  ignoreId: string;
  effectiveTo: string;
}) {
  const [existing] = await db
    .select()
    .from(timeLogMonitoringIgnoreTable)
    .where(
      and(
        eq(timeLogMonitoringIgnoreTable.id, ignoreId),
        eq(timeLogMonitoringIgnoreTable.workspaceId, workspaceId),
      ),
    )
    .limit(1);
  if (!existing)
    throw new HTTPException(404, { message: "Ignore entry not found" });
  await assertCanIgnore({
    workspaceId,
    actorId,
    targetUserId: existing.userId,
  });
  if (!isValidLocalDate(effectiveTo) || effectiveTo < existing.effectiveFrom) {
    throw new HTTPException(400, {
      message: "End date cannot precede start date",
    });
  }
  const [updated] = await db
    .update(timeLogMonitoringIgnoreTable)
    .set({ effectiveTo, endedByUserId: actorId, updatedAt: new Date() })
    .where(eq(timeLogMonitoringIgnoreTable.id, ignoreId))
    .returning();
  await publishEvent("time_log_ignore.ended", {
    workspaceId,
    userId: actorId,
    entityId: ignoreId,
    entityName: existing.userId,
    oldData: existing,
    newData: updated,
  });
  const policies = await listPolicies(workspaceId);
  const timezone = policies[policies.length - 1]?.timezone ?? "UTC";
  const today = formatLocalDate(new Date(), timezone);
  const recomputeFrom = addLocalDays(effectiveTo, 1);
  if (recomputeFrom <= today) {
    await recomputeWorkspaceRange({
      workspaceId,
      fromDate: recomputeFrom,
      toDate: today,
      userIds: [existing.userId],
    });
  }
  return updated;
}

async function resolveRange(
  workspaceId: string,
  period: string,
  from?: string,
  to?: string,
) {
  const policies = await listPolicies(workspaceId);
  const latest = policies[policies.length - 1];
  if (!latest) return null;
  if (period === "custom") {
    if (
      !from ||
      !to ||
      !isValidLocalDate(from) ||
      !isValidLocalDate(to) ||
      from > to
    ) {
      throw new HTTPException(400, { message: "Invalid custom date range" });
    }
    return { from, to, policy: latest };
  }
  return { ...defaultPeriodRange(period, latest.timezone), policy: latest };
}

export async function getMonitoringOverview({
  workspaceId,
  period,
  from,
  to,
  status,
  search,
  teamId,
}: {
  workspaceId: string;
  period: string;
  from?: string;
  to?: string;
  status?: string;
  search?: string;
  teamId?: string;
}) {
  const range = await resolveRange(workspaceId, period, from, to);
  if (!range)
    return { configured: false, from: null, to: null, totals: {}, members: [] };
  const conditions = [
    eq(timeLogDailySummaryTable.workspaceId, workspaceId),
    gte(timeLogDailySummaryTable.localDate, range.from),
    lte(timeLogDailySummaryTable.localDate, range.to),
  ];
  let teamUserIds: string[] | undefined;
  if (status) conditions.push(eq(timeLogDailySummaryTable.status, status));
  if (search) {
    const searchCondition = or(
      ilike(userTable.name, `%${search}%`),
      ilike(userTable.email, `%${search}%`),
    );
    if (searchCondition) conditions.push(searchCondition);
  }
  if (teamId) {
    const teamMembers = await db
      .select({ userId: teamMemberTable.userId })
      .from(teamMemberTable)
      .innerJoin(teamTable, eq(teamMemberTable.teamId, teamTable.id))
      .where(
        and(eq(teamTable.id, teamId), eq(teamTable.workspaceId, workspaceId)),
      );
    if (!teamMembers.length) {
      return {
        configured: true,
        from: range.from,
        to: range.to,
        policy: range.policy,
        totals: {},
        members: [],
        ignoredMembers: [],
      };
    }
    teamUserIds = teamMembers.map((member) => member.userId);
    conditions.push(inArray(timeLogDailySummaryTable.userId, teamUserIds));
  }
  const rows = await db
    .select({
      userId: timeLogDailySummaryTable.userId,
      userName: userTable.name,
      userEmail: userTable.email,
      localDate: timeLogDailySummaryTable.localDate,
      expectedMinutes: timeLogDailySummaryTable.expectedMinutes,
      loggedMinutes: timeLogDailySummaryTable.loggedMinutes,
      gapMinutes: timeLogDailySummaryTable.gapMinutes,
      status: timeLogDailySummaryTable.status,
      flags: timeLogDailySummaryTable.flags,
    })
    .from(timeLogDailySummaryTable)
    .innerJoin(userTable, eq(timeLogDailySummaryTable.userId, userTable.id))
    .where(and(...conditions))
    .orderBy(asc(userTable.name), asc(timeLogDailySummaryTable.localDate));

  const ignoredMembers = (await listMonitoringIgnores(workspaceId)).filter(
    (entry) =>
      entry.effectiveFrom <= range.to &&
      (!entry.effectiveTo || entry.effectiveTo >= range.from) &&
      (!teamUserIds || teamUserIds.includes(entry.userId)),
  );
  const ignoredUserIds = new Set(ignoredMembers.map((entry) => entry.userId));

  const members = new Map<
    string,
    {
      userId: string;
      userName: string;
      userEmail: string;
      expectedMinutes: number;
      loggedMinutes: number;
      gapMinutes: number;
      missingDays: number;
      underLoggedDays: number;
      completeDays: number;
      anomalyDays: number;
    }
  >();
  const totals: Record<string, number> = {};
  for (const row of rows) {
    if (ignoredUserIds.has(row.userId)) continue;
    totals[row.status] = (totals[row.status] ?? 0) + 1;
    const item = members.get(row.userId) ?? {
      userId: row.userId,
      userName: row.userName,
      userEmail: row.userEmail,
      expectedMinutes: 0,
      loggedMinutes: 0,
      gapMinutes: 0,
      missingDays: 0,
      underLoggedDays: 0,
      completeDays: 0,
      anomalyDays: 0,
    };
    item.expectedMinutes += row.expectedMinutes;
    item.loggedMinutes += row.loggedMinutes;
    item.gapMinutes += row.gapMinutes;
    if (row.status === "missing") item.missingDays += 1;
    if (row.status === "under_logged") item.underLoggedDays += 1;
    if (row.status === "complete") item.completeDays += 1;
    if ((row.flags as string[]).length) item.anomalyDays += 1;
    members.set(row.userId, item);
  }
  return {
    configured: true,
    from: range.from,
    to: range.to,
    policy: range.policy,
    totals,
    members: [...members.values()],
    ignoredMembers,
  };
}

export async function getMemberMonitoring({
  workspaceId,
  userId,
  period,
  from,
  to,
}: {
  workspaceId: string;
  userId: string;
  period: string;
  from?: string;
  to?: string;
}) {
  const range = await resolveRange(workspaceId, period, from, to);
  if (!range) return { configured: false, days: [] };
  const [member] = await db
    .select({ name: userTable.name, email: userTable.email })
    .from(workspaceUserTable)
    .innerJoin(userTable, eq(workspaceUserTable.userId, userTable.id))
    .where(
      and(
        eq(workspaceUserTable.workspaceId, workspaceId),
        eq(workspaceUserTable.userId, userId),
      ),
    )
    .limit(1);
  if (!member)
    throw new HTTPException(404, { message: "Workspace member not found" });
  const days = await db
    .select()
    .from(timeLogDailySummaryTable)
    .where(
      and(
        eq(timeLogDailySummaryTable.workspaceId, workspaceId),
        eq(timeLogDailySummaryTable.userId, userId),
        gte(timeLogDailySummaryTable.localDate, range.from),
        lte(timeLogDailySummaryTable.localDate, range.to),
      ),
    )
    .orderBy(desc(timeLogDailySummaryTable.localDate));
  const policies = await listPolicies(workspaceId);
  const policyById = new Map(policies.map((policy) => [policy.id, policy]));
  const daysWithEntries = await Promise.all(
    days.map(async (day) => {
      const timezone =
        policyById.get(day.policyId)?.timezone ?? range.policy.timezone;
      const bounds = utcBoundsForLocalDate(day.localDate, timezone);
      const entries = await db
        .select({
          id: timeEntryTable.id,
          duration: timeEntryTable.duration,
          startTime: timeEntryTable.startTime,
          endTime: timeEntryTable.endTime,
          description: timeEntryTable.description,
          taskId: taskTable.id,
          taskTitle: taskTable.title,
          taskNumber: taskTable.number,
          projectId: projectTable.id,
          projectName: projectTable.name,
          projectSlug: projectTable.slug,
        })
        .from(timeEntryTable)
        .innerJoin(taskTable, eq(timeEntryTable.taskId, taskTable.id))
        .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
        .where(
          and(
            eq(projectTable.workspaceId, workspaceId),
            eq(timeEntryTable.userId, userId),
            gte(timeEntryTable.startTime, bounds.from),
            lt(timeEntryTable.startTime, bounds.to),
          ),
        )
        .orderBy(asc(timeEntryTable.startTime));
      return { ...day, entries };
    }),
  );
  return {
    configured: true,
    member: { userId, ...member },
    from: range.from,
    to: range.to,
    days: daysWithEntries,
  };
}

export async function getMyMonitoring(args: {
  workspaceId: string;
  userId: string;
  period: string;
  from?: string;
  to?: string;
}) {
  const policies = await listPolicies(args.workspaceId);
  if (policies.length && !policies[policies.length - 1]?.selfViewEnabled) {
    throw new HTTPException(403, {
      message: "Self monitoring view is disabled",
    });
  }
  return getMemberMonitoring(args);
}

export async function queueMonitoringRun({
  workspaceId,
  fromDate,
  toDate,
  actorId,
  triggerType = "manual",
}: {
  workspaceId: string;
  fromDate: string;
  toDate: string;
  actorId?: string;
  triggerType?: string;
}) {
  const [run] = await db
    .insert(timeLogMonitoringRunTable)
    .values({
      workspaceId,
      fromDate,
      toDate,
      triggerType,
      requestedByUserId: actorId,
    })
    .onConflictDoNothing()
    .returning();
  if (!run) {
    const [activeRun] = await db
      .select()
      .from(timeLogMonitoringRunTable)
      .where(
        and(
          eq(timeLogMonitoringRunTable.workspaceId, workspaceId),
          or(
            eq(timeLogMonitoringRunTable.status, "pending"),
            eq(timeLogMonitoringRunTable.status, "processing"),
          ),
        ),
      )
      .limit(1);
    if (activeRun) return activeRun;
    throw new HTTPException(409, {
      message: "A monitoring run is already active",
    });
  }
  if (actorId) {
    await publishEvent("time_log_recompute.queued", {
      workspaceId,
      userId: actorId,
      entityId: run.id,
      entityName: `${fromDate} to ${toDate}`,
      snapshot: run,
    });
  }
  void processMonitoringRun(run.id);
  return run;
}

export async function processMonitoringRun(runId: string) {
  const [run] = await db
    .update(timeLogMonitoringRunTable)
    .set({
      status: "processing",
      startedAt: new Date(),
      lockedAt: new Date(),
      lockedBy: process.pid.toString(),
    })
    .where(
      and(
        eq(timeLogMonitoringRunTable.id, runId),
        eq(timeLogMonitoringRunTable.status, "pending"),
      ),
    )
    .returning();
  if (!run) return;
  try {
    const result = await recomputeWorkspaceRange({
      workspaceId: run.workspaceId,
      fromDate: run.fromDate,
      toDate: run.toDate,
    });
    await db
      .update(timeLogMonitoringRunTable)
      .set({
        ...result,
        status: "completed",
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(timeLogMonitoringRunTable.id, runId));
  } catch (error) {
    await db
      .update(timeLogMonitoringRunTable)
      .set({
        status: "failed",
        lastError: error instanceof Error ? error.message : String(error),
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(timeLogMonitoringRunTable.id, runId));
  }
}

export async function getMonitoringRun(workspaceId: string, runId: string) {
  const [run] = await db
    .select()
    .from(timeLogMonitoringRunTable)
    .where(
      and(
        eq(timeLogMonitoringRunTable.workspaceId, workspaceId),
        eq(timeLogMonitoringRunTable.id, runId),
      ),
    )
    .limit(1);
  if (!run)
    throw new HTTPException(404, { message: "Monitoring run not found" });
  return run;
}
