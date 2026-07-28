import { and, asc, eq, inArray, max, or } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import {
  assetTable,
  columnTable,
  externalLinkTable,
  projectMemberTable,
  projectTable,
  taskFollowerTable,
  taskRelationTable,
  taskTable,
  workflowStatusTable,
  workspaceUserTable,
} from "../../database/schema";
import { publishEvent } from "../../events";
import { requireProjectAccess } from "../../utils/project-access";
import { normalizeStatusString } from "../validate-task-fields";
import getNextTaskNumber from "./get-next-task-number";

type DbOrTx = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

function isSameProjectMove(
  sourceProjectId: string,
  destinationProjectId: string,
) {
  return sourceProjectId === destinationProjectId;
}

async function getProjectWorkflowStatuses(projectId: string, type: string) {
  const [project] = await db
    .select()
    .from(projectTable)
    .where(eq(projectTable.id, projectId))
    .limit(1);

  if (!project) return [];

  if (project.applyWorkflowScheme) {
    return db
      .select()
      .from(workflowStatusTable)
      .where(
        and(
          eq(workflowStatusTable.scope, "workspace"),
          eq(workflowStatusTable.workspaceId, project.workspaceId),
          eq(workflowStatusTable.type, type),
        ),
      )
      .orderBy(asc(workflowStatusTable.position));
  }
  return db
    .select()
    .from(workflowStatusTable)
    .where(
      and(
        eq(workflowStatusTable.scope, "project"),
        eq(workflowStatusTable.projectId, projectId),
        eq(workflowStatusTable.type, type),
      ),
    )
    .orderBy(asc(workflowStatusTable.position));
}

async function resolveDestinationStatus(
  _dbOrTx: DbOrTx,
  destinationProjectId: string,
  taskType: string,
  currentStatusName: string,
  requestedStatus?: string,
) {
  const destinationStatuses = await getProjectWorkflowStatuses(
    destinationProjectId,
    taskType,
  );

  if (destinationStatuses.length === 0) {
    throw new HTTPException(400, {
      message: `Destination project does not have a workflow for type '${taskType}'`,
    });
  }

  const requestedStatusRow = requestedStatus
    ? destinationStatuses.find(
        (s) =>
          s.id === requestedStatus ||
          s.name.trim().toLowerCase() === requestedStatus.trim().toLowerCase(),
      )
    : null;

  if (requestedStatus && !requestedStatusRow) {
    throw new HTTPException(400, {
      message: "Selected status is not valid for the destination project",
    });
  }

  const matchingCurrentStatus = destinationStatuses.find(
    (s) =>
      s.name.trim().toLowerCase() === currentStatusName.trim().toLowerCase(),
  );

  return requestedStatusRow ?? matchingCurrentStatus ?? destinationStatuses[0];
}

async function getNextTaskPosition(
  dbOrTx: DbOrTx,
  projectId: string,
  statusId: string,
) {
  const [maxPositionResult] = await dbOrTx
    .select({ maxPosition: max(taskTable.position) })
    .from(taskTable)
    .where(
      and(eq(taskTable.projectId, projectId), eq(taskTable.statusId, statusId)),
    );

  return (maxPositionResult?.maxPosition ?? 0) + 1;
}

async function getAllowedDestinationParticipants(
  dbOrTx: DbOrTx,
  workspaceId: string,
  projectId: string,
  userIds: string[],
) {
  const uniqueUserIds = [...new Set(userIds)];
  if (uniqueUserIds.length === 0) return new Set<string>();

  const rows = await dbOrTx
    .select({
      userId: workspaceUserTable.userId,
      workspaceRole: workspaceUserTable.role,
      projectRole: projectMemberTable.role,
    })
    .from(workspaceUserTable)
    .leftJoin(
      projectMemberTable,
      and(
        eq(projectMemberTable.projectId, projectId),
        eq(projectMemberTable.userId, workspaceUserTable.userId),
      ),
    )
    .where(
      and(
        eq(workspaceUserTable.workspaceId, workspaceId),
        inArray(workspaceUserTable.userId, uniqueUserIds),
      ),
    );

  return new Set(
    rows
      .filter(
        ({ workspaceRole, projectRole }) =>
          workspaceRole === "owner" ||
          workspaceRole === "admin" ||
          projectRole === "pm" ||
          projectRole === "member",
      )
      .map(({ userId }) => userId),
  );
}

async function moveTask({
  taskId,
  destinationProjectId,
  destinationStatus,
  currentUserId,
}: {
  taskId: string;
  destinationProjectId: string;
  destinationStatus?: string;
  currentUserId: string;
}) {
  const existingTask = await db.query.taskTable.findFirst({
    where: eq(taskTable.id, taskId),
  });

  if (!existingTask) {
    throw new HTTPException(404, {
      message: "Task not found",
    });
  }

  if (isSameProjectMove(existingTask.projectId, destinationProjectId)) {
    throw new HTTPException(400, {
      message: "Task is already in that project",
    });
  }

  // Authorize the destination before resolving any of its workflow or project
  // details. This keeps the move endpoint from exposing destination data to a
  // user who can only see the source project.
  await requireProjectAccess(currentUserId, destinationProjectId, "view");

  const result = await db.transaction(async (tx) => {
    // Membership changes lock their project as well, so these locks make the
    // access re-check and the move one atomic decision. A stable order avoids
    // deadlocks when concurrent moves travel in opposite directions.
    const lockedProjects = await tx
      .select({
        id: projectTable.id,
        name: projectTable.name,
        workspaceId: projectTable.workspaceId,
      })
      .from(projectTable)
      .where(
        inArray(projectTable.id, [
          existingTask.projectId,
          destinationProjectId,
        ]),
      )
      .orderBy(asc(projectTable.id))
      .for("update");

    const sourceProject = lockedProjects.find(
      (project) => project.id === existingTask.projectId,
    );
    const destinationProject = lockedProjects.find(
      (project) => project.id === destinationProjectId,
    );

    if (!sourceProject || !destinationProject) {
      throw new HTTPException(404, { message: "Project not found" });
    }

    if (sourceProject.workspaceId !== destinationProject.workspaceId) {
      throw new HTTPException(400, {
        message: "Tasks can only be moved within the same workspace",
      });
    }

    const [lockedTask] = await tx
      .select()
      .from(taskTable)
      .where(eq(taskTable.id, taskId))
      .limit(1)
      .for("update");

    if (!lockedTask) {
      throw new HTTPException(404, { message: "Task not found" });
    }

    if (lockedTask.projectId !== sourceProject.id) {
      throw new HTTPException(409, {
        message: "Task was moved by another request",
      });
    }

    const followers = await tx
      .select({ userId: taskFollowerTable.userId })
      .from(taskFollowerTable)
      .where(eq(taskFollowerTable.taskId, taskId));

    const allowedParticipants = await getAllowedDestinationParticipants(
      tx,
      destinationProject.workspaceId,
      destinationProject.id,
      [
        currentUserId,
        ...(lockedTask.userId ? [lockedTask.userId] : []),
        ...(lockedTask.reporterId ? [lockedTask.reporterId] : []),
        ...followers.map((follower) => follower.userId),
      ],
    );

    // Re-check after taking the project lock. A PM may have removed the actor
    // from the destination while this request was waiting to enter the move.
    if (!allowedParticipants.has(currentUserId)) {
      throw new HTTPException(403, {
        message: "You do not have permission to access this project",
      });
    }

    const resolvedStatus = await resolveDestinationStatus(
      tx,
      destinationProjectId,
      lockedTask.type,
      lockedTask.status,
      destinationStatus,
    );

    const [nextTaskNumber, nextPosition] = await Promise.all([
      getNextTaskNumber(destinationProjectId, tx),
      getNextTaskPosition(tx, destinationProjectId, resolvedStatus.id),
    ]);

    const invalidFollowerIds = followers
      .map((follower) => follower.userId)
      .filter((userId) => !allowedParticipants.has(userId));

    if (invalidFollowerIds.length > 0) {
      await tx
        .delete(taskFollowerTable)
        .where(
          and(
            eq(taskFollowerTable.taskId, taskId),
            inArray(taskFollowerTable.userId, invalidFollowerIds),
          ),
        );
    }

    // Hierarchy, sprint, and task relations are project-scoped. Moving a
    // single task detaches both sides that would otherwise become an invalid
    // cross-project reference.
    await tx
      .update(taskTable)
      .set({ parentId: null })
      .where(
        and(
          eq(taskTable.parentId, taskId),
          eq(taskTable.projectId, sourceProject.id),
        ),
      );

    await tx
      .delete(taskRelationTable)
      .where(
        or(
          eq(taskRelationTable.sourceTaskId, taskId),
          eq(taskRelationTable.targetTaskId, taskId),
        ),
      );

    // External links are owned by a project integration. Reusing a source
    // integration reference after the task moves would let destination users
    // observe or mutate data through credentials they cannot manage.
    await tx
      .delete(externalLinkTable)
      .where(eq(externalLinkTable.taskId, taskId));

    const destColumns = await tx
      .select()
      .from(columnTable)
      .where(eq(columnTable.projectId, destinationProjectId));
    const matchingCol = destColumns.find(
      (col) =>
        normalizeStatusString(col.name) ===
          normalizeStatusString(resolvedStatus.name) ||
        normalizeStatusString(col.slug) ===
          normalizeStatusString(resolvedStatus.name),
    );
    const resolvedColumnId = matchingCol?.id ?? null;

    const [updatedTask] = await tx
      .update(taskTable)
      .set({
        projectId: destinationProjectId,
        status: resolvedStatus.name,
        statusId: resolvedStatus.id,
        columnId: resolvedColumnId,
        number: nextTaskNumber + 1,
        position: nextPosition,
        parentId: null,
        sprintId: null,
        userId:
          lockedTask.userId && allowedParticipants.has(lockedTask.userId)
            ? lockedTask.userId
            : null,
        reporterId:
          lockedTask.reporterId &&
          allowedParticipants.has(lockedTask.reporterId)
            ? lockedTask.reporterId
            : null,
      })
      .where(
        and(
          eq(taskTable.id, taskId),
          eq(taskTable.projectId, sourceProject.id),
        ),
      )
      .returning();

    if (!updatedTask) {
      throw new HTTPException(500, {
        message: "Failed to move task",
      });
    }

    await tx
      .update(assetTable)
      .set({ projectId: destinationProjectId })
      .where(eq(assetTable.taskId, taskId));

    return {
      movedTask: updatedTask,
      sourceProject,
      destinationProject,
      resolvedStatus,
    };
  });

  await publishEvent("task.moved", {
    taskId,
    type: "moved",
    userId: currentUserId,
    fromProjectId: result.sourceProject.id,
    fromProjectName: result.sourceProject.name,
    toProjectId: result.destinationProject.id,
    toProjectName: result.destinationProject.name,
    oldStatus: existingTask.status,
    newStatus: result.resolvedStatus.name,
  });

  return {
    task: result.movedTask,
    sourceProjectId: result.sourceProject.id,
    destinationProjectId: result.destinationProject.id,
  };
}

export default moveTask;
