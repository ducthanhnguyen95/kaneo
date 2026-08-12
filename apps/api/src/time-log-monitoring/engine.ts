import { and, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import db from "../database";
import {
  projectTable,
  taskTable,
  timeEntryTable,
  timeLogDailySummaryTable,
  timeLogMonitoringIgnoreTable,
  userTable,
  workspaceUserTable,
} from "../database/schema";
import {
  enumerateLocalDates,
  formatLocalDate,
  localDateWeekday,
  resolveSubmissionDeadline,
  utcBoundsForLocalDate,
} from "./date-utils";
import { getPolicyForDate } from "./policy-service";
import { CALCULATION_VERSION, type MonitoringStatus } from "./types";

type WorkspaceMember = {
  userId: string;
  joinedAt: Date;
  name: string;
  email: string;
};

function isEffectiveOn(
  range: { effectiveFrom: string; effectiveTo: string | null },
  localDate: string,
) {
  return (
    range.effectiveFrom <= localDate &&
    (!range.effectiveTo || range.effectiveTo >= localDate)
  );
}

export function resolveStatus({
  expectedMinutes,
  loggedMinutes,
  allowedVarianceMinutes,
  overLoggedThresholdMinutes,
  deadline,
  now,
}: {
  expectedMinutes: number;
  loggedMinutes: number;
  allowedVarianceMinutes: number;
  overLoggedThresholdMinutes: number;
  deadline: Date;
  now: Date;
}): MonitoringStatus {
  if (expectedMinutes === 0) return "non_working_day";
  if (loggedMinutes > expectedMinutes + overLoggedThresholdMinutes) {
    return "over_logged";
  }
  if (loggedMinutes >= Math.max(0, expectedMinutes - allowedVarianceMinutes)) {
    return "complete";
  }
  if (now < deadline) return "not_due";
  return loggedMinutes === 0 ? "missing" : "under_logged";
}

async function removeSummary(
  workspaceId: string,
  userId: string,
  localDate: string,
) {
  await db
    .delete(timeLogDailySummaryTable)
    .where(
      and(
        eq(timeLogDailySummaryTable.workspaceId, workspaceId),
        eq(timeLogDailySummaryTable.userId, userId),
        eq(timeLogDailySummaryTable.localDate, localDate),
      ),
    );
}

async function evaluateMemberDay({
  workspaceId,
  member,
  localDate,
  now,
  ignored,
}: {
  workspaceId: string;
  member: WorkspaceMember;
  localDate: string;
  now: Date;
  ignored: boolean;
}) {
  const policy = await getPolicyForDate(workspaceId, localDate);
  if (!policy || ignored) {
    await removeSummary(workspaceId, member.userId, localDate);
    return false;
  }

  // Monitoring begins on the first local day after the member joined.
  if (localDate <= formatLocalDate(member.joinedAt, policy.timezone)) {
    await removeSummary(workspaceId, member.userId, localDate);
    return false;
  }

  const { from, to } = utcBoundsForLocalDate(localDate, policy.timezone);
  const entries = await db
    .select({
      id: timeEntryTable.id,
      duration: timeEntryTable.duration,
      startTime: timeEntryTable.startTime,
      endTime: timeEntryTable.endTime,
      createdAt: timeEntryTable.createdAt,
    })
    .from(timeEntryTable)
    .innerJoin(taskTable, eq(timeEntryTable.taskId, taskTable.id))
    .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
    .where(
      and(
        eq(projectTable.workspaceId, workspaceId),
        eq(timeEntryTable.userId, member.userId),
        gte(timeEntryTable.startTime, from),
        lt(timeEntryTable.startTime, to),
      ),
    );

  const flags = new Set<string>();
  let loggedMinutes = 0;
  for (const entry of entries) {
    const duration = entry.duration ?? 0;
    const invalidRange = Boolean(
      entry.endTime && entry.endTime < entry.startTime,
    );
    const futureEntry = entry.startTime > now;
    if (duration <= 0) flags.add("invalid_duration");
    if (duration > 0 && !invalidRange && !futureEntry)
      loggedMinutes += duration;
    if (duration > policy.maxEntryMinutes) flags.add("excessive_entry");
    if (invalidRange) flags.add("invalid_time_range");
    if (futureEntry) flags.add("future_entry");
    if (
      entry.endTime &&
      formatLocalDate(entry.endTime, policy.timezone) !== localDate
    ) {
      flags.add("cross_midnight");
    }
  }

  const isWorkingDay = (policy.workingDays as number[]).includes(
    localDateWeekday(localDate),
  );
  const expectedMinutes = isWorkingDay ? policy.requiredMinutesPerDay : 0;
  if (!isWorkingDay && entries.length > 0) flags.add("worked_non_working_day");

  const deadline = resolveSubmissionDeadline({
    localDate,
    workingDays: policy.workingDays as number[],
    graceDays: policy.submissionGraceDays,
    deadlineTime: policy.submissionDeadlineTime,
    timezone: policy.timezone,
  });
  const lastEntryCreatedAt = entries.reduce<Date | null>(
    (latest, entry) =>
      !latest || entry.createdAt > latest ? entry.createdAt : latest,
    null,
  );
  if (lastEntryCreatedAt && lastEntryCreatedAt > deadline) {
    flags.add("late_submission");
  }

  const status = resolveStatus({
    expectedMinutes,
    loggedMinutes,
    allowedVarianceMinutes: policy.allowedVarianceMinutes,
    overLoggedThresholdMinutes: policy.overLoggedThresholdMinutes,
    deadline,
    now,
  });
  const isFinalized = now >= deadline;
  const gapMinutes = Math.max(expectedMinutes - loggedMinutes, 0);
  const starts = entries.map((entry) => entry.startTime.getTime());
  const firstLogAt = starts.length ? new Date(Math.min(...starts)) : null;
  const lastLogAt = starts.length ? new Date(Math.max(...starts)) : null;

  await db
    .insert(timeLogDailySummaryTable)
    .values({
      workspaceId,
      userId: member.userId,
      policyId: policy.id,
      localDate,
      expectedMinutes,
      loggedMinutes,
      gapMinutes,
      entriesCount: entries.length,
      status,
      flags: [...flags].sort(),
      firstLogAt,
      lastLogAt,
      lastEntryCreatedAt,
      isFinalized,
      evaluatedAt: now,
      finalizedAt: isFinalized ? now : null,
      calculationVersion: CALCULATION_VERSION,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        timeLogDailySummaryTable.workspaceId,
        timeLogDailySummaryTable.userId,
        timeLogDailySummaryTable.localDate,
      ],
      set: {
        policyId: policy.id,
        expectedMinutes,
        loggedMinutes,
        gapMinutes,
        entriesCount: entries.length,
        status,
        flags: [...flags].sort(),
        firstLogAt,
        lastLogAt,
        lastEntryCreatedAt,
        isFinalized,
        evaluatedAt: now,
        finalizedAt: isFinalized
          ? sql`COALESCE(${timeLogDailySummaryTable.finalizedAt}, ${now})`
          : null,
        calculationVersion: CALCULATION_VERSION,
        updatedAt: now,
      },
    });
  return true;
}

export async function recomputeWorkspaceRange({
  workspaceId,
  fromDate,
  toDate,
  now = new Date(),
  userIds,
}: {
  workspaceId: string;
  fromDate: string;
  toDate: string;
  now?: Date;
  userIds?: string[];
}) {
  const memberConditions = [eq(workspaceUserTable.workspaceId, workspaceId)];
  if (userIds?.length)
    memberConditions.push(inArray(workspaceUserTable.userId, userIds));
  const members = await db
    .select({
      userId: workspaceUserTable.userId,
      joinedAt: workspaceUserTable.joinedAt,
      name: userTable.name,
      email: userTable.email,
    })
    .from(workspaceUserTable)
    .innerJoin(userTable, eq(workspaceUserTable.userId, userTable.id))
    .where(and(...memberConditions));

  const ignores = await db
    .select()
    .from(timeLogMonitoringIgnoreTable)
    .where(
      and(
        eq(timeLogMonitoringIgnoreTable.workspaceId, workspaceId),
        lte(timeLogMonitoringIgnoreTable.effectiveFrom, toDate),
        or(
          isNull(timeLogMonitoringIgnoreTable.effectiveTo),
          gte(timeLogMonitoringIgnoreTable.effectiveTo, fromDate),
        ),
      ),
    );

  let processedDays = 0;
  for (const localDate of enumerateLocalDates(fromDate, toDate)) {
    for (const member of members) {
      const ignored = ignores.some(
        (entry) =>
          entry.userId === member.userId && isEffectiveOn(entry, localDate),
      );
      if (
        await evaluateMemberDay({
          workspaceId,
          member,
          localDate,
          now,
          ignored,
        })
      ) {
        processedDays += 1;
      }
    }
  }

  return { processedUsers: members.length, processedDays };
}
