import { client } from "@kaneo/libs";

export type StatusInput = {
  id?: string;
  name: string;
  category: "todo" | "in_progress" | "done";
  position: number;
};

export async function updateWorkspaceWorkflow({
  workspaceId,
  type,
  statuses,
  statusMappings,
}: {
  workspaceId: string;
  type: string;
  statuses: StatusInput[];
  statusMappings?: Array<{ fromStatusId: string; toStatusId: string }>;
}) {
  const response = await (client as any)["workflow-status"].workspace[
    ":workspaceId"
  ].type[":type"].$post({
    param: { workspaceId, type },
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
