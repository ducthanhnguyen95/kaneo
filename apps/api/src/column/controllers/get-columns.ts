import { and, eq } from "drizzle-orm";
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

  const normalizeName = (name: string) =>
    name.trim().toLowerCase().replace(/\s+/g, " ");

  // De-duplicate statuses by name
  const seenStatusNames = new Set<string>();
  const uniqueStatuses = [];
  for (const st of projectStatuses) {
    const normName = normalizeName(st.name);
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

  // Identify task statuses, sort them by position
  const taskStatuses = projectStatuses
    .filter((st) => st.type === "task")
    .sort((a, b) => a.position - b.position);

  // Initial baseline list of unique normalized status names
  const L: string[] = [];
  const seenBaseline = new Set<string>();
  for (const st of taskStatuses) {
    const norm = normalizeName(st.name);
    if (!seenBaseline.has(norm)) {
      seenBaseline.add(norm);
      L.push(norm);
    }
  }

  // Get all other issue types represented in the project
  const otherTypes = Array.from(new Set(projectStatuses.map((st) => st.type)))
    .filter((t) => t !== "task")
    .sort(); // Stable sorting for issue types

  for (const t of otherTypes) {
    const tStatuses = projectStatuses
      .filter((st) => st.type === t)
      .sort((a, b) => a.position - b.position);

    for (let i = 0; i < tStatuses.length; i++) {
      const s = tStatuses[i];
      if (!s) continue;
      const sName = normalizeName(s.name);

      const lIndex = L.indexOf(sName);
      if (lIndex !== -1) {
        // Already in baseline list, skip
        continue;
      }

      // 1. Look for predecessor in T that is in L
      let predIndexInL = -1;
      let pNewCount = 0;
      for (let j = i - 1; j >= 0; j--) {
        const p = tStatuses[j];
        if (!p) continue;
        const pName = normalizeName(p.name);
        const pIdx = L.indexOf(pName);
        if (pIdx !== -1) {
          predIndexInL = pIdx;
          break;
        }
        pNewCount++;
      }

      if (predIndexInL !== -1) {
        // Insert at predIndexInL + pNewCount + 1
        L.splice(predIndexInL + pNewCount + 1, 0, sName);
        continue;
      }

      // 2. Look for successor in T that is in L
      let succIndexInL = -1;
      let sNewCount = 0;
      for (let j = i + 1; j < tStatuses.length; j++) {
        const q = tStatuses[j];
        if (!q) continue;
        const qName = normalizeName(q.name);
        const qIdx = L.indexOf(qName);
        if (qIdx !== -1) {
          succIndexInL = qIdx;
          break;
        }
        sNewCount++;
      }

      if (succIndexInL !== -1) {
        // Insert at max(0, succIndexInL - sNewCount)
        const insertIdx = Math.max(0, succIndexInL - sNewCount);
        L.splice(insertIdx, 0, sName);
        continue;
      }

      // 3. Fallback: append to end
      L.push(sName);
    }
  }

  // Sort uniqueStatuses strictly by index in relative list L
  uniqueStatuses.sort((a, b) => {
    const idxA = L.indexOf(normalizeName(a.name));
    const idxB = L.indexOf(normalizeName(b.name));
    return idxA - idxB;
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
