import { describe, expect, it } from "vitest";
import {
  isScheduledPolicyEditable,
  resolvePolicyVersions,
} from "../../../apps/api/src/time-log-monitoring/policy-versioning";

describe("time-log policy versioning", () => {
  it("exposes a first future policy as editable upcoming policy", () => {
    const policy = {
      id: "future",
      effectiveFrom: "2026-08-13",
      effectiveTo: null,
    };
    expect(resolvePolicyVersions([policy], "2026-08-12")).toEqual({
      current: null,
      upcoming: policy,
    });
    expect(isScheduledPolicyEditable(policy, "2026-08-12", false)).toBe(true);
  });

  it("keeps an effective policy immutable while exposing its next version", () => {
    const current = {
      id: "current",
      effectiveFrom: "2026-08-01",
      effectiveTo: "2026-08-12",
    };
    const upcoming = {
      id: "upcoming",
      effectiveFrom: "2026-08-13",
      effectiveTo: null,
    };
    expect(resolvePolicyVersions([upcoming, current], "2026-08-12")).toEqual({
      current,
      upcoming,
    });
    expect(isScheduledPolicyEditable(current, "2026-08-12", false)).toBe(false);
  });

  it("does not edit a scheduled policy that already has results", () => {
    expect(
      isScheduledPolicyEditable(
        {
          effectiveFrom: "2026-08-13",
          effectiveTo: null,
        },
        "2026-08-12",
        true,
      ),
    ).toBe(false);
  });
});
