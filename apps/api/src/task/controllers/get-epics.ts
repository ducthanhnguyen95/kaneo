import { and, asc, eq, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { columnTable, projectTable, sprintTable } from "../../database/schema";

type EpicTreeNode = {
  id: string;
  title: string;
  number: number | null;
  status: string;
  priority: string | null;
  type: string;
  parentId: string | null;
  dueDate: Date | null;
  startDate: Date | null;
  userId: string | null;
  assigneeName: string | null;
  projectId: string;
  depth: number;
  children: EpicTreeNode[];
  progress: { completed: number; total: number };
};

async function getEpics(projectId: string) {
  const project = await db.query.projectTable.findFirst({
    where: eq(projectTable.id, projectId),
  });

  if (!project) {
    throw new HTTPException(404, { message: "Project not found" });
  }

  // Column metadata drives status display (name/color/icon) and progress:
  // a task counts as "completed" when its status maps to a column flagged as
  // final, instead of hardcoding the legacy "done" slug.
  const columns = await db
    .select({
      slug: columnTable.slug,
      name: columnTable.name,
      icon: columnTable.icon,
      color: columnTable.color,
      isFinal: columnTable.isFinal,
      position: columnTable.position,
    })
    .from(columnTable)
    .where(eq(columnTable.projectId, projectId))
    .orderBy(asc(columnTable.position));

  const finalSlugs = new Set(
    columns.filter((c) => c.isFinal).map((c) => c.slug),
  );

  const activeSprint = await db.query.sprintTable.findFirst({
    where: and(
      eq(sprintTable.projectId, projectId),
      eq(sprintTable.status, "active"),
    ),
  });
  const activeSprintId = activeSprint?.id || null;

  // Fetch entire hierarchy: epics, stories, tasks under those stories
  const { rows } = await db.execute(sql`
    WITH RECURSIVE hierarchy AS (
      SELECT
        t.id, t.title, t.number, t.status, t.priority, t.type,
        t.parent_id, t.due_date, t.start_date, t.assignee_id as user_id,
        t.project_id, u.name as assignee_name,
        t.sprint_id,
        0 as depth
      FROM task t
      LEFT JOIN "user" u ON t.assignee_id = u.id
      WHERE t.project_id = ${projectId} AND t.type = 'epic' AND t.is_deleted = false

      UNION ALL

      SELECT
        t.id, t.title, t.number, t.status, t.priority, t.type,
        t.parent_id, t.due_date, t.start_date, t.assignee_id as user_id,
        t.project_id, u.name as assignee_name,
        t.sprint_id,
        h.depth + 1
      FROM task t
      LEFT JOIN "user" u ON t.assignee_id = u.id
      INNER JOIN hierarchy h ON t.parent_id = h.id
      WHERE t.project_id = ${projectId} AND t.is_deleted = false
    )
    SELECT * FROM hierarchy ORDER BY depth ASC, id ASC
  `);

  type RawRow = {
    id: string;
    title: string;
    number: number | null;
    status: string;
    priority: string | null;
    type: string;
    parent_id: string | null;
    due_date: Date | null;
    start_date: Date | null;
    user_id: string | null;
    assignee_name: string | null;
    project_id: string;
    sprint_id: string | null;
    depth: number;
  };

  const flat = (rows as unknown as RawRow[]).map((r) => ({
    id: r.id,
    title: r.title,
    number: r.number,
    status: r.status,
    priority: r.priority,
    type: r.type,
    parentId: r.parent_id,
    dueDate: r.due_date,
    startDate: r.start_date,
    userId: r.user_id,
    assigneeName: r.assignee_name,
    projectId: r.project_id,
    sprintId: r.sprint_id,
    depth: Number(r.depth),
    children: [] as EpicTreeNode[],
    progress: { completed: 0, total: 0 },
  }));

  const nodeMap = new Map<string, EpicTreeNode>(flat.map((n) => [n.id, n]));

  // Build tree
  const roots: EpicTreeNode[] = [];
  for (const node of flat) {
    if (node.type !== "epic" && node.sprintId !== activeSprintId) {
      continue;
    }

    if (node.parentId && nodeMap.has(node.parentId)) {
      nodeMap.get(node.parentId)?.children.push(node);
    } else if (node.type === "epic") {
      roots.push(node);
    }
  }

  // Calculate progress bottom-up: count done tasks in subtree
  function calcProgress(node: EpicTreeNode): {
    completed: number;
    total: number;
  } {
    if (node.children.length === 0) {
      const isDone = finalSlugs.has(node.status);
      const isTaskLevel = node.type === "task" || node.type === "subtask";
      if (isTaskLevel) {
        node.progress = { completed: isDone ? 1 : 0, total: 1 };
      } else {
        node.progress = { completed: 0, total: 0 };
      }
      return node.progress;
    }

    let completed = 0;
    let total = 0;
    for (const child of node.children) {
      const childProgress = calcProgress(child);
      completed += childProgress.completed;
      total += childProgress.total;
    }
    node.progress = { completed, total };
    return node.progress;
  }

  for (const root of roots) {
    calcProgress(root);
  }

  return { data: roots, columns, projectSlug: project.slug };
}

export default getEpics;
