import { ApiRequestError, throwApiRequestError } from "@/lib/api-request-error";

export class ProjectMemberRequestError extends ApiRequestError {
  constructor(status: number, code?: string) {
    super(status, code, `Project member request failed with status ${status}`);
    this.name = "ProjectMemberRequestError";
  }
}

export async function throwProjectMemberRequestError(response: Response) {
  try {
    await throwApiRequestError(response);
  } catch (error) {
    if (error instanceof ApiRequestError) {
      throw new ProjectMemberRequestError(error.status, error.code);
    }
    throw error;
  }
}
