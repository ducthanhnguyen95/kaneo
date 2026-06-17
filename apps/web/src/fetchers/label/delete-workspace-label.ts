import { client } from "@kaneo/libs";

async function deleteWorkspaceLabel(id: string) {
  const response = await client.label[":id"].all.$delete({
    param: { id },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  const data = await response.json();

  return data;
}

export default deleteWorkspaceLabel;
