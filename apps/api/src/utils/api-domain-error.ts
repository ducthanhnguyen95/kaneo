export const API_DOMAIN_ERRORS = {
  PROJECT_MEMBERSHIP_IMMUTABLE: {
    status: 409,
    message: "A project membership cannot be moved between projects",
  },
  PROJECT_LAST_PM: {
    status: 409,
    message: "Assign another PM before changing or removing the last PM",
  },
  WORKSPACE_PM_REPLACEMENT_REQUIRED: {
    status: 409,
    message: "Assign a workspace owner before removing this project PM",
  },
  PROJECT_NOT_FOUND: {
    status: 404,
    message: "Project not found",
  },
  PROJECT_MEMBER_WORKSPACE_MISMATCH: {
    status: 409,
    message: "The selected user is no longer a member of this workspace",
  },
  PROJECT_PM_REQUIRED: {
    status: 409,
    message: "A project must have at least one PM",
  },
} as const;

export type ApiDomainErrorCode = keyof typeof API_DOMAIN_ERRORS;

type ApiDomainErrorDefinition = (typeof API_DOMAIN_ERRORS)[ApiDomainErrorCode];

export class ApiDomainError extends Error {
  readonly code: ApiDomainErrorCode;
  readonly status: ApiDomainErrorDefinition["status"];

  constructor(code: ApiDomainErrorCode) {
    const definition = API_DOMAIN_ERRORS[code];
    super(definition.message);
    this.name = "ApiDomainError";
    this.code = code;
    this.status = definition.status;
  }
}

const DATABASE_CONSTRAINT_ERROR_CODES: Record<string, ApiDomainErrorCode> = {
  project_member_project_immutable: "PROJECT_MEMBERSHIP_IMMUTABLE",
  project_member_last_pm: "PROJECT_LAST_PM",
  workspace_member_pm_replacement_required: "WORKSPACE_PM_REPLACEMENT_REQUIRED",
  project_member_project_exists: "PROJECT_NOT_FOUND",
  project_member_workspace_match: "PROJECT_MEMBER_WORKSPACE_MISMATCH",
  project_has_pm: "PROJECT_PM_REQUIRED",
};

type ErrorWithDatabaseMetadata = {
  cause?: unknown;
  constraint?: unknown;
};

function findDatabaseConstraint(error: unknown): string | undefined {
  const visited = new Set<unknown>();
  let current = error;

  while (current && typeof current === "object" && !visited.has(current)) {
    visited.add(current);
    const candidate = current as ErrorWithDatabaseMetadata;

    if (typeof candidate.constraint === "string") {
      return candidate.constraint;
    }

    current = candidate.cause;
  }

  return undefined;
}

export function getDatabaseDomainError(
  error: unknown,
): ApiDomainError | undefined {
  const constraint = findDatabaseConstraint(error);
  if (!constraint) return undefined;

  const code = DATABASE_CONSTRAINT_ERROR_CODES[constraint];
  return code ? new ApiDomainError(code) : undefined;
}
