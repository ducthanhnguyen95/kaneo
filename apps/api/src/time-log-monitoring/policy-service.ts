import { and, asc, desc, eq, gte, isNull, lte, or } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../database";
import { timeLogMonitoringPolicyTable } from "../database/schema";
import {
  isValidLocalDate,
  isValidLocalTime,
  isValidTimezone,
} from "./date-utils";
import type { MonitoringPolicy } from "./types";

export function validatePolicyInput(
  input: Omit<MonitoringPolicy, "id" | "workspaceId">,
) {
  if (!input.name.trim() || !isValidTimezone(input.timezone)) {
    throw new HTTPException(400, { message: "Invalid monitoring policy" });
  }
  if (
    !Array.isArray(input.workingDays) ||
    input.workingDays.length === 0 ||
    input.workingDays.some(
      (day) => !Number.isInteger(day) || day < 1 || day > 7,
    )
  ) {
    throw new HTTPException(400, {
      message: "Working days must use ISO values 1 to 7",
    });
  }
  if (!isValidLocalTime(input.submissionDeadlineTime)) {
    throw new HTTPException(400, {
      message: "Invalid submission deadline time",
    });
  }
  if (
    !isValidLocalDate(input.effectiveFrom) ||
    (input.effectiveTo && !isValidLocalDate(input.effectiveTo)) ||
    (input.effectiveTo && input.effectiveTo < input.effectiveFrom)
  ) {
    throw new HTTPException(400, { message: "Invalid policy effective range" });
  }
  const nonNegative = [
    input.requiredMinutesPerDay,
    input.allowedVarianceMinutes,
    input.overLoggedThresholdMinutes,
    input.submissionGraceDays,
  ];
  if (nonNegative.some((value) => !Number.isInteger(value) || value < 0)) {
    throw new HTTPException(400, {
      message: "Policy minute values must be non-negative integers",
    });
  }
  if (
    input.requiredMinutesPerDay > 1440 ||
    input.allowedVarianceMinutes > 1440 ||
    input.overLoggedThresholdMinutes > 1440 ||
    input.submissionGraceDays > 30
  ) {
    throw new HTTPException(400, {
      message: "Policy values exceed supported daily limits",
    });
  }
  if (
    !Number.isInteger(input.maxEntryMinutes) ||
    input.maxEntryMinutes <= 0 ||
    input.maxEntryMinutes > 1440
  ) {
    throw new HTTPException(400, {
      message: "Maximum entry minutes must be positive",
    });
  }
}

export async function getPolicyForDate(workspaceId: string, localDate: string) {
  const [policy] = await db
    .select()
    .from(timeLogMonitoringPolicyTable)
    .where(
      and(
        eq(timeLogMonitoringPolicyTable.workspaceId, workspaceId),
        eq(timeLogMonitoringPolicyTable.isEnabled, true),
        lte(timeLogMonitoringPolicyTable.effectiveFrom, localDate),
        or(
          isNull(timeLogMonitoringPolicyTable.effectiveTo),
          gte(timeLogMonitoringPolicyTable.effectiveTo, localDate),
        ),
      ),
    )
    .orderBy(desc(timeLogMonitoringPolicyTable.effectiveFrom))
    .limit(1);
  return policy;
}

export async function listPolicies(workspaceId: string) {
  return db
    .select()
    .from(timeLogMonitoringPolicyTable)
    .where(eq(timeLogMonitoringPolicyTable.workspaceId, workspaceId))
    .orderBy(asc(timeLogMonitoringPolicyTable.effectiveFrom));
}
