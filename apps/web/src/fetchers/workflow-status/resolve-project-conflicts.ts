import { client } from "@kaneo/libs";

export type MappingItem = {
  type: string;
  fromStatus: string;
  toStatus: string;
};

export async function resolveProjectConflicts({
  projectId,
  mappings,
}: {
  projectId: string;
  mappings: MappingItem[];
}) {
  const response = await (client as any)["workflow-status"].project[
    ":projectId"
  ]["resolve-conflicts"].$post({
    param: { projectId },
    json: { mappings },
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(errorText);
  }

  return response.json();
}
