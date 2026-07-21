export class ProjectMemberRequestError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, code?: string) {
    super(`Project member request failed with status ${status}`);
    this.name = "ProjectMemberRequestError";
    this.status = status;
    this.code = code;
  }
}

export async function throwProjectMemberRequestError(response: Response) {
  const payload = await response
    .clone()
    .json()
    .catch(() => null);
  const code =
    payload && typeof payload === "object" && "code" in payload
      ? String(payload.code)
      : undefined;

  throw new ProjectMemberRequestError(response.status, code);
}
