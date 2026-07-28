import { client } from "@kaneo/libs";
import type { StatusInput } from "./update-workspace-workflow";

export async function updateProjectWorkflow({
  projectId,
  type,
  statuses,
  statusMappings,
}: {
  projectId: string;
  type: string;
  statuses: StatusInput[];
  statusMappings?: Array<{ fromStatusId: string; toStatusId: string }>;
}) {
  const response = await (client as any)["workflow-status"].project[
    ":projectId"
  ].type[":type"].$post({
    param: { projectId, type },
    json: { statuses, statusMappings },
  });

  if (!response.ok) {
    const errorText = await response.text();
    let parsed: any = null;
    try {
      parsed = JSON.parse(errorText);
    } catch {}
    const err = new Error(parsed?.message || errorText);
    (err as any).status = response.status;
    (err as any).data = parsed;
    throw err;
  }

  return response.json();
}
