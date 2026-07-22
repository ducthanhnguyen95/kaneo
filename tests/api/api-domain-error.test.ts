import { describe, expect, it } from "vitest";
import { getDatabaseDomainError } from "../../apps/api/src/utils/api-domain-error";

describe("database domain error mapping", () => {
  it.each([
    ["project_member_project_immutable", "PROJECT_MEMBERSHIP_IMMUTABLE", 409],
    ["project_member_last_pm", "PROJECT_LAST_PM", 409],
    [
      "workspace_member_pm_replacement_required",
      "WORKSPACE_PM_REPLACEMENT_REQUIRED",
      409,
    ],
    ["project_member_project_exists", "PROJECT_NOT_FOUND", 404],
    [
      "project_member_workspace_match",
      "PROJECT_MEMBER_WORKSPACE_MISMATCH",
      409,
    ],
    ["project_has_pm", "PROJECT_PM_REQUIRED", 409],
  ])("maps %s to %s", (constraint, code, status) => {
    const postgresError = Object.assign(new Error("database detail"), {
      constraint,
    });
    const drizzleError = new Error("query failed", { cause: postgresError });

    expect(getDatabaseDomainError(drizzleError)).toMatchObject({
      code,
      status,
    });
  });

  it("does not expose or remap unrelated database failures", () => {
    const postgresError = Object.assign(new Error("database detail"), {
      constraint: "unrelated_constraint",
    });

    expect(getDatabaseDomainError(postgresError)).toBeUndefined();
  });
});
