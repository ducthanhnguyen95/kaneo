import { client } from "@kaneo/libs";

async function getEmployeeTimesheet({
  workspaceId,
  userId,
}: {
  workspaceId: string;
  userId: string;
}) {
  const response = await client["time-entry"].timesheet[
    ":workspaceId"
  ].employee[":userId"].$get({
    param: { workspaceId, userId },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  return response.json();
}

export default getEmployeeTimesheet;
