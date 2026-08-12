import { and, eq, lt, or } from "drizzle-orm";
import db from "../database";
import {
  timeLogMonitoringPolicyTable,
  timeLogMonitoringRunTable,
} from "../database/schema";
import { addLocalDays, formatLocalDate } from "./date-utils";
import { queueMonitoringRun } from "./service";

let sweepRunning = false;

export async function runTimeLogMonitoringSweep() {
  if (process.env.ENABLE_TIME_LOG_MONITORING !== "true" || sweepRunning) return;
  sweepRunning = true;
  try {
    const staleBefore = new Date(Date.now() - 60 * 60 * 1000);
    await db
      .update(timeLogMonitoringRunTable)
      .set({
        status: "failed",
        lastError: "Monitoring run lease expired",
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          or(
            eq(timeLogMonitoringRunTable.status, "pending"),
            eq(timeLogMonitoringRunTable.status, "processing"),
          ),
          lt(timeLogMonitoringRunTable.updatedAt, staleBefore),
        ),
      );
    const policies = await db
      .select({
        workspaceId: timeLogMonitoringPolicyTable.workspaceId,
        timezone: timeLogMonitoringPolicyTable.timezone,
        effectiveFrom: timeLogMonitoringPolicyTable.effectiveFrom,
        isEnabled: timeLogMonitoringPolicyTable.isEnabled,
        submissionGraceDays: timeLogMonitoringPolicyTable.submissionGraceDays,
      })
      .from(timeLogMonitoringPolicyTable);
    const latestByWorkspace = new Map<string, (typeof policies)[number]>();
    for (const policy of policies) {
      const current = latestByWorkspace.get(policy.workspaceId);
      if (!current || policy.effectiveFrom > current.effectiveFrom) {
        latestByWorkspace.set(policy.workspaceId, policy);
      }
    }
    for (const [workspaceId, policy] of latestByWorkspace) {
      if (!policy.isEnabled) continue;
      const timezone = policy.timezone;
      const today = formatLocalDate(new Date(), timezone);
      if (policy.effectiveFrom > today) continue;
      const lookbackDays = Math.min(
        180,
        Math.max(7, policy.submissionGraceDays * 3 + 7),
      );
      await queueMonitoringRun({
        workspaceId,
        fromDate: addLocalDays(today, -lookbackDays),
        toDate: today,
        triggerType: "scheduler",
      });
    }
  } catch (error) {
    console.error("Time-log monitoring sweep failed:", error);
  } finally {
    sweepRunning = false;
  }
}
