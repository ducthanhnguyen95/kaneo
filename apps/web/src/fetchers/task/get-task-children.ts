import { client } from "@kaneo/libs";
import type Task from "@/types/task";

async function getTaskChildren(
  projectId: string,
  parentId: string,
  types?: string,
): Promise<Task[]> {
  const response = await client.task.tasks[":projectId"].$get({
    param: { projectId },
    query: {
      parentId,
      types: types ?? "story,task,subtask,bug,change_request,uat_bug,other",
    },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  const json = await response.json();

  // Flatten all tasks from columns + archived/planned
  const data = json.data;
  const allTasks: Task[] = [];
  for (const col of data.columns) {
    allTasks.push(...(col.tasks as Task[]));
  }
  allTasks.push(...(data.archivedTasks as Task[]));
  allTasks.push(...(data.plannedTasks as Task[]));

  // Columns arrive grouped by status; sort by task number so the list
  // keeps a stable order when a task's status changes
  allTasks.sort((a, b) => (a.number ?? 0) - (b.number ?? 0));

  return allTasks;
}

export default getTaskChildren;
