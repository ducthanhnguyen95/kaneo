import { describe, expect, it } from "vitest";
import {
  MAX_TIME_ENTRY_MINUTES,
  resolveTimeEntryDuration,
} from "../../../apps/api/src/utils/time-entry-duration";

describe("canonical time-entry duration", () => {
  it("calculates start/end duration in minutes", () => {
    expect(
      resolveTimeEntryDuration({
        startTime: new Date("2026-08-12T01:00:00.000Z"),
        endTime: new Date("2026-08-12T03:30:00.000Z"),
      }),
    ).toBe(150);
  });

  it("keeps a provided manual duration in minutes", () => {
    expect(
      resolveTimeEntryDuration({
        startTime: new Date("2026-08-12T01:00:00.000Z"),
        providedDuration: 150,
      }),
    ).toBe(150);
  });

  it("rejects invalid ranges and entries longer than one day", () => {
    expect(() =>
      resolveTimeEntryDuration({
        startTime: new Date("2026-08-12T03:00:00.000Z"),
        endTime: new Date("2026-08-12T01:00:00.000Z"),
      }),
    ).toThrow("End time must be after start time");
    expect(() =>
      resolveTimeEntryDuration({
        startTime: new Date("2026-08-12T01:00:00.000Z"),
        providedDuration: MAX_TIME_ENTRY_MINUTES + 1,
      }),
    ).toThrow("Time entry duration must be between");
  });
});
