import { and, eq, inArray, isNull } from "drizzle-orm";
import db from "../../database";
import {
  projectMemberTable,
  projectTable,
  workspaceUserTable,
} from "../../database/schema";

async function getProjects(
  workspaceId: string,
  userId: string,
  includeArchived = false,
) {
  const [workspaceMembership] = await db
    .select({ role: workspaceUserTable.role })
    .from(workspaceUserTable)
    .where(
      and(
        eq(workspaceUserTable.workspaceId, workspaceId),
        eq(workspaceUserTable.userId, userId),
      ),
    )
    .limit(1);

  const hasWorkspaceOverride =
    workspaceMembership?.role === "owner" ||
    workspaceMembership?.role === "admin";
  const directMemberships = await db
    .select({
      projectId: projectMemberTable.projectId,
      role: projectMemberTable.role,
    })
    .from(projectMemberTable)
    .innerJoin(projectTable, eq(projectMemberTable.projectId, projectTable.id))
    .where(
      and(
        eq(projectTable.workspaceId, workspaceId),
        eq(projectMemberTable.userId, userId),
      ),
    );
  const directRoleByProject = new Map(
    directMemberships.map((membership) => [
      membership.projectId,
      membership.role,
    ]),
  );

  if (!hasWorkspaceOverride && directMemberships.length === 0) {
    return [];
  }

  const archiveFilter = includeArchived
    ? eq(projectTable.workspaceId, workspaceId)
    : and(
        eq(projectTable.workspaceId, workspaceId),
        isNull(projectTable.archivedAt),
      );
  const visibilityFilter = hasWorkspaceOverride
    ? archiveFilter
    : and(
        archiveFilter,
        inArray(
          projectTable.id,
          directMemberships.map((membership) => membership.projectId),
        ),
      );

  const projects = await db.query.projectTable.findMany({
    where: visibilityFilter,
    columns: {
      sprintSeq: false,
    },
    with: {
      tasks: true,
    },
  });

  const projectsWithStatistics = projects.map((project) => {
    const directRole = directRoleByProject.get(project.id);
    const projectRole =
      directRole === "pm" || directRole === "member" ? directRole : null;
    const totalTasks = project.tasks.length;
    const completedTasks = project.tasks.filter(
      (task) => task.status === "done" || task.status === "archived",
    ).length;
    const completionPercentage =
      totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    const dueDate = project.tasks.reduce((earliest: Date | null, task) => {
      if (!earliest || (task.dueDate && task.dueDate < earliest))
        return task.dueDate;
      return earliest;
    }, null);

    return {
      ...project,
      projectRole,
      canManage: hasWorkspaceOverride || projectRole === "pm",
      statistics: {
        completionPercentage,
        totalTasks,
        dueDate,
      },
      archivedTasks: [],
      plannedTasks: [],
      columns: [],
    };
  });

  return projectsWithStatistics;
}

export default getProjects;
