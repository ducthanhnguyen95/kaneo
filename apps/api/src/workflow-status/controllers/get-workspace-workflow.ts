import { and, eq } from "drizzle-orm";
import db from "../../database";
import * as schema from "../../database/schema";
import { ensureWorkspaceWorkflowDefaults } from "./seed-workspace-defaults";

export async function getWorkspaceWorkflow(workspaceId: string) {
  const statuses = await ensureWorkspaceWorkflowDefaults(workspaceId);
  return statuses.sort((a, b) => a.position - b.position);
}
