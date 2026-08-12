import { describe, expect, it } from "vitest";
import { FIXED_OTP, getFixedOtp } from "../../../apps/api/src/utils/fixed-otp";

describe("getFixedOtp", () => {
  it("returns the fixed OTP when the feature flag is true", () => {
    expect(getFixedOtp("true")).toBe("123456");
    expect(getFixedOtp("true")).toBe(FIXED_OTP);
  });

  it.each([
    undefined,
    "false",
    "TRUE",
    "1",
    "",
  ])("keeps fixed OTP disabled for %s", (value) => {
    expect(getFixedOtp(value)).toBeUndefined();
  });
});
