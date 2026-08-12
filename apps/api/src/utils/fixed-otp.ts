export const FIXED_OTP = "123456";

export function getFixedOtp(
  enabled = process.env.ENABLE_FIXED_OTP,
): string | undefined {
  return enabled === "true" ? FIXED_OTP : undefined;
}
