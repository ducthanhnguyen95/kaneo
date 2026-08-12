export const MONITORING_STATUSES = [
  "not_due",
  "missing",
  "under_logged",
  "complete",
  "over_logged",
  "non_working_day",
] as const;

export type MonitoringStatus = (typeof MONITORING_STATUSES)[number];

export type MonitoringPolicy = {
  id: string;
  workspaceId: string;
  name: string;
  timezone: string;
  workingDays: number[];
  requiredMinutesPerDay: number;
  allowedVarianceMinutes: number;
  overLoggedThresholdMinutes: number;
  maxEntryMinutes: number;
  submissionDeadlineTime: string;
  submissionGraceDays: number;
  selfViewEnabled: boolean;
  isEnabled: boolean;
  effectiveFrom: string;
  effectiveTo: string | null;
};

export const CALCULATION_VERSION = 1;
export const MAX_RECOMPUTE_DAYS = 31;
