import { and, asc, eq } from "drizzle-orm";
import db from "../../database";
import { projectTable, workflowStatusTable } from "../../database/schema";

async function getColumns(projectId: string) {
  const [project] = await db
    .select()
    .from(projectTable)
    .where(eq(projectTable.id, projectId))
    .limit(1);

  if (!project) return [];

  let projectStatuses = [];
  if (project.applyWorkflowScheme) {
    projectStatuses = await db
      .select()
      .from(workflowStatusTable)
      .where(
        and(
          eq(workflowStatusTable.scope, "workspace"),
          eq(workflowStatusTable.workspaceId, project.workspaceId),
        ),
      );
  } else {
    projectStatuses = await db
      .select()
      .from(workflowStatusTable)
      .where(
        and(
          eq(workflowStatusTable.scope, "project"),
          eq(workflowStatusTable.projectId, projectId),
        ),
      );
  }

  // De-duplicate statuses by name
  const seenStatusNames = new Set<string>();
  const uniqueStatuses = [];
  for (const st of projectStatuses) {
    const normName = st.name.trim().toLowerCase();
    if (!seenStatusNames.has(normName)) {
      seenStatusNames.add(normName);
      uniqueStatuses.push(st);
    }
  }

  const getCategoryGroup = (
    category: string,
  ): "todo" | "in_progress" | "done" => {
    const norm = category
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, "");
    if (
      norm === "todo" ||
      norm === "backlog" ||
      norm === "planned" ||
      norm === "to_do"
    ) {
      return "todo";
    }
    if (
      norm === "done" ||
      norm === "completed" ||
      norm === "resolved" ||
      norm === "closed" ||
      norm === "finished" ||
      norm === "archived"
    ) {
      return "done";
    }
    return "in_progress";
  };

  const categoryOrder = { todo: 0, in_progress: 1, done: 2 };
  uniqueStatuses.sort((a, b) => {
    const catA = categoryOrder[getCategoryGroup(a.category)] ?? 0;
    const catB = categoryOrder[getCategoryGroup(b.category)] ?? 0;
    if (catA !== catB) return catA - catB;
    return a.position - b.position;
  });

  return uniqueStatuses.map((st) => ({
    id: st.id,
    projectId,
    slug: st.name,
    name: st.name,
    position: st.position,
    isFinal: getCategoryGroup(st.category) === "done",
    color: null,
    icon: null,
  }));
}

export default getColumns;
