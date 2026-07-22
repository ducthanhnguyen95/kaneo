import { describe, expect, it } from "vitest";
import {
  ApiRequestError,
  getApiErrorTranslationKey,
  throwApiRequestError,
} from "./api-request-error";

describe("API request error mapping", () => {
  it.each([
    [
      "PROJECT_MEMBERSHIP_IMMUTABLE",
      "projectMembers:toast.membershipImmutableError",
    ],
    ["PROJECT_LAST_PM", "projectMembers:toast.lastPmError"],
    [
      "WORKSPACE_PM_REPLACEMENT_REQUIRED",
      "team:membersTable.pmReplacementRequired",
    ],
    ["PROJECT_NOT_FOUND", "projectMembers:toast.projectNotFoundError"],
    [
      "PROJECT_MEMBER_WORKSPACE_MISMATCH",
      "projectMembers:toast.workspaceMismatchError",
    ],
    ["PROJECT_PM_REQUIRED", "common:modals.createProject.pmRequiredError"],
  ])("maps %s to its translation", (code, translationKey) => {
    expect(getApiErrorTranslationKey(new ApiRequestError(409, code))).toBe(
      translationKey,
    );
  });

  it("ignores unknown error codes", () => {
    expect(
      getApiErrorTranslationKey(new ApiRequestError(500, "UNKNOWN")),
    ).toBeNull();
  });

  it("parses the stable code without exposing database details", async () => {
    const response = Response.json(
      {
        code: "PROJECT_LAST_PM",
        message: "Assign another PM",
      },
      { status: 409 },
    );

    await expect(throwApiRequestError(response)).rejects.toMatchObject({
      name: "ApiRequestError",
      status: 409,
      code: "PROJECT_LAST_PM",
      message: "Assign another PM",
    });
  });
});
