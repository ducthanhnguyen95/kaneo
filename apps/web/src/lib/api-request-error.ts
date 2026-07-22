export class ApiRequestError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, code?: string, message?: string) {
    super(message || `Request failed with status ${status}`);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
  }
}

const API_ERROR_TRANSLATION_KEYS = {
  PROJECT_MEMBERSHIP_IMMUTABLE: "projectMembers:toast.membershipImmutableError",
  PROJECT_LAST_PM: "projectMembers:toast.lastPmError",
  WORKSPACE_PM_REPLACEMENT_REQUIRED: "team:membersTable.pmReplacementRequired",
  PROJECT_NOT_FOUND: "projectMembers:toast.projectNotFoundError",
  PROJECT_MEMBER_WORKSPACE_MISMATCH:
    "projectMembers:toast.workspaceMismatchError",
  PROJECT_PM_REQUIRED: "common:modals.createProject.pmRequiredError",
} as const;

export function getApiErrorTranslationKey(
  error: unknown,
):
  | (typeof API_ERROR_TRANSLATION_KEYS)[keyof typeof API_ERROR_TRANSLATION_KEYS]
  | null {
  if (!error || typeof error !== "object" || !("code" in error)) return null;

  const code = String(error.code) as keyof typeof API_ERROR_TRANSLATION_KEYS;
  return API_ERROR_TRANSLATION_KEYS[code] ?? null;
}

export async function throwApiRequestError(
  response: Response,
  fallbackMessage?: string,
): Promise<never> {
  const payload = await response
    .clone()
    .json()
    .catch(() => null);
  const code =
    payload && typeof payload === "object" && "code" in payload
      ? String(payload.code)
      : undefined;
  const message =
    payload && typeof payload === "object" && "message" in payload
      ? String(payload.message)
      : fallbackMessage;

  throw new ApiRequestError(response.status, code, message);
}
