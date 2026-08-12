import { describe, expect, it } from "vitest";
import {
  addLocalDays,
  enumerateLocalDates,
  formatLocalDate,
  localDateWeekday,
  resolveSubmissionDeadline,
  utcBoundsForLocalDate,
} from "../../../apps/api/src/time-log-monitoring/date-utils";
import { resolveStatus } from "../../../apps/api/src/time-log-monitoring/engine";

describe("time-log monitoring dates", () => {
  it("enumerates inclusive local dates and ISO weekdays", () => {
    expect(enumerateLocalDates("2026-08-10", "2026-08-12")).toEqual([
      "2026-08-10",
      "2026-08-11",
      "2026-08-12",
    ]);
    expect(localDateWeekday("2026-08-10")).toBe(1);
    expect(addLocalDays("2026-08-31", 1)).toBe("2026-09-01");
  });

  it("uses the policy timezone for daily UTC bounds", () => {
    const bounds = utcBoundsForLocalDate("2026-08-12", "Asia/Ho_Chi_Minh");
    expect(bounds.from.toISOString()).toBe("2026-08-11T17:00:00.000Z");
    expect(bounds.to.toISOString()).toBe("2026-08-12T17:00:00.000Z");
    expect(formatLocalDate(bounds.from, "Asia/Ho_Chi_Minh")).toBe("2026-08-12");
  });

  it("keeps local-day boundaries correct across DST", () => {
    const bounds = utcBoundsForLocalDate("2026-03-08", "America/New_York");
    expect(bounds.from.toISOString()).toBe("2026-03-08T05:00:00.000Z");
    expect(bounds.to.toISOString()).toBe("2026-03-09T04:00:00.000Z");
    expect(bounds.to.getTime() - bounds.from.getTime()).toBe(
      23 * 60 * 60 * 1000,
    );
  });

  it("counts grace days using working days", () => {
    const deadline = resolveSubmissionDeadline({
      localDate: "2026-08-14",
      workingDays: [1, 2, 3, 4, 5],
      graceDays: 1,
      deadlineTime: "10:00",
      timezone: "Asia/Ho_Chi_Minh",
    });
    expect(deadline.toISOString()).toBe("2026-08-17T03:00:00.000Z");
  });
});

describe("time-log monitoring status", () => {
  const base = {
    expectedMinutes: 480,
    allowedVarianceMinutes: 15,
    overLoggedThresholdMinutes: 120,
    deadline: new Date("2026-08-12T03:00:00.000Z"),
    now: new Date("2026-08-12T04:00:00.000Z"),
  };

  it("marks missing, under, complete and over-logged days", () => {
    expect(resolveStatus({ ...base, loggedMinutes: 0 })).toBe("missing");
    expect(resolveStatus({ ...base, loggedMinutes: 240 })).toBe("under_logged");
    expect(resolveStatus({ ...base, loggedMinutes: 465 })).toBe("complete");
    expect(resolveStatus({ ...base, loggedMinutes: 601 })).toBe("over_logged");
  });

  it("keeps an incomplete day not due before its deadline", () => {
    expect(
      resolveStatus({
        ...base,
        loggedMinutes: 0,
        now: new Date("2026-08-12T02:59:59.000Z"),
      }),
    ).toBe("not_due");
  });
});
