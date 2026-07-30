import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import db, { schema } from "../../apps/api/src/database";
import { waitForEventHandlers } from "../../apps/api/src/events";
import { createApp } from "../../apps/api/src/index";
import { mockAnonymousSession, mockAuthenticatedSession } from "./helpers/auth";
import { resetTestDatabase } from "./helpers/database";
import {
  createProjectFixture,
  createWorkspaceMember,
} from "./helpers/fixtures";

async function createUserInWorkspace(workspaceId: string, name: string) {
  const userId = `user-${randomUUID()}`;
  const [user] = await db
    .insert(schema.userTable)
    .values({
      id: userId,
      email: `${userId}@example.com`,
      emailVerified: true,
      name,
    })
    .returning();

  if (!user) throw new Error("Failed to create test user");

  await db.insert(schema.workspaceUserTable).values({
    workspaceId,
    userId: user.id,
    role: "member",
    joinedAt: new Date(),
  });

  return user;
}

describe("API integration: task creation", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("rejects unauthenticated task creation requests", async () => {
    const member = await createWorkspaceMember();
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });

    mockAnonymousSession();
    const { app } = createApp();

    const response = await app.request(`/api/task/${project.id}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        title: "Unauthorized task",
        description: "Should not be created",
        priority: "low",
        status: "to-do",
      }),
    });

    expect(response.status).toBe(401);
    await expect(response.text()).resolves.toBe("Unauthorized");
  });

  it("creates a task with the matching column, assignee, and next number", async () => {
    const member = await createWorkspaceMember();
    const { project, columns } = await createProjectFixture({
      workspaceId: member.workspace.id,
      name: "Delivery",
      slug: "delivery",
    });

    const [todoStatus] = await db
      .select({ id: schema.workflowStatusTable.id })
      .from(schema.workflowStatusTable)
      .where(
        and(
          eq(schema.workflowStatusTable.scope, "workspace"),
          eq(schema.workflowStatusTable.workspaceId, member.workspace.id),
          eq(schema.workflowStatusTable.name, "To Do"),
          eq(schema.workflowStatusTable.type, "task"),
        ),
      )
      .limit(1);

    await db.insert(schema.taskTable).values({
      projectId: project.id,
      userId: member.user.id,
      title: "Existing task",
      description: "Already there",
      status: "To Do",
      statusId: todoStatus.id,
      columnId: columns.todo.id,
      priority: "medium",
      number: 1,
      position: 1,
    });

    mockAuthenticatedSession(member.user);
    const { app } = createApp();

    const response = await app.request(`/api/task/${project.id}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        title: "Ship integration flow",
        description: "Cover the first create-task path",
        priority: "high",
        status: "to-do",
        userId: member.user.id,
      }),
    });

    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      id: string;
      projectId: string;
      title: string;
      description: string;
      priority: string;
      status: string;
      userId: string | null;
      number: number | null;
      position: number | null;
      assigneeName?: string;
    };

    expect(payload).toMatchObject({
      projectId: project.id,
      title: "Ship integration flow",
      description: "Cover the first create-task path",
      priority: "high",
      status: "To Do",
      userId: member.user.id,
      number: 2,
      position: 2,
      assigneeName: member.user.name,
    });

    const persistedTask = await db.query.taskTable.findFirst({
      where: eq(schema.taskTable.id, payload.id),
    });

    expect(persistedTask).toMatchObject({
      id: payload.id,
      projectId: project.id,
      columnId: columns.todo.id,
      userId: member.user.id,
      title: "Ship integration flow",
      priority: "high",
      status: "To Do",
      number: 2,
      position: 2,
    });
  });

  it("rejects task creation for users outside the project workspace", async () => {
    const member = await createWorkspaceMember();
    const outsiderId = `user-${randomUUID()}`;
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });

    const [outsider] = await db
      .insert(schema.userTable)
      .values({
        id: outsiderId,
        email: `${outsiderId}@example.com`,
        emailVerified: true,
        name: "Task Outsider",
      })
      .returning();

    mockAuthenticatedSession(outsider);
    const { app } = createApp();

    const response = await app.request(`/api/task/${project.id}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        title: "Forbidden task",
        description: "Should not be created",
        priority: "low",
        status: "to-do",
      }),
    });

    expect(response.status).toBe(403);
    await expect(response.text()).resolves.toBe(
      "You don't have access to this workspace",
    );

    const persistedTask = await db.query.taskTable.findFirst({
      where: and(
        eq(schema.taskTable.projectId, project.id),
        eq(schema.taskTable.title, "Forbidden task"),
      ),
    });

    expect(persistedTask).toBeUndefined();
  });

  it("creates an unassigned task with parsed dates when optional fields are provided", async () => {
    const member = await createWorkspaceMember();
    const { project, columns } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });

    mockAuthenticatedSession(member.user);
    const { app } = createApp();

    const response = await app.request(`/api/task/${project.id}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        title: "Plan release cut",
        description: "Track optional fields too",
        priority: "medium",
        status: "in-progress",
        startDate: "2026-04-01T09:00:00.000Z",
        dueDate: "2026-04-05T17:00:00.000Z",
      }),
    });

    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      id: string;
      userId: string | null;
      columnId: string | null;
      startDate: string | null;
      dueDate: string | null;
      assigneeName?: string;
    };

    expect(payload).toMatchObject({
      userId: null,
      columnId: columns.inProgress.id,
      startDate: "2026-04-01T09:00:00.000Z",
      dueDate: "2026-04-05T17:00:00.000Z",
    });
    expect(payload.assigneeName).toBeUndefined();

    const persistedTask = await db.query.taskTable.findFirst({
      where: eq(schema.taskTable.id, payload.id),
    });

    expect(persistedTask).toMatchObject({
      id: payload.id,
      userId: null,
      columnId: columns.inProgress.id,
      status: "In Progress",
    });
    expect(persistedTask?.startDate?.toISOString()).toBe(
      "2026-04-01T09:00:00.000Z",
    );
    expect(persistedTask?.dueDate?.toISOString()).toBe(
      "2026-04-05T17:00:00.000Z",
    );
  });

  it("creates tasks without a column when the status has no matching project column", async () => {
    const member = await createWorkspaceMember();
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });

    mockAuthenticatedSession(member.user);
    const { app } = createApp();

    const response = await app.request(`/api/task/${project.id}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        title: "Future status task",
        description: "Status does not map to a seeded column",
        priority: "low",
        status: "planned",
      }),
    });

    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      id: string;
      status: string;
      columnId: string | null;
      position: number | null;
    };

    expect(payload).toMatchObject({
      status: "planned",
      columnId: null,
      position: 1,
    });

    const persistedTask = await db.query.taskTable.findFirst({
      where: eq(schema.taskTable.id, payload.id),
    });

    expect(persistedTask).toMatchObject({
      id: payload.id,
      status: "planned",
      columnId: null,
      position: 1,
    });
  });
});

describe("API integration: task listing", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("includes direct parent details for Kanban cards", async () => {
    const member = await createWorkspaceMember();
    const { project, columns } = await createProjectFixture({
      workspaceId: member.workspace.id,
      slug: "delivery",
    });

    const [parent] = await db
      .insert(schema.taskTable)
      .values({
        projectId: project.id,
        title: "Checkout epic",
        status: "to-do",
        columnId: columns.todo.id,
        priority: "high",
        type: "epic",
        number: 12,
        position: 1,
      })
      .returning();

    if (!parent) throw new Error("Failed to create parent task fixture");

    const [child] = await db
      .insert(schema.taskTable)
      .values({
        projectId: project.id,
        title: "Validate payment details",
        status: "to-do",
        columnId: columns.todo.id,
        priority: "medium",
        type: "story",
        parentId: parent.id,
        number: 13,
        position: 2,
      })
      .returning();

    if (!child) throw new Error("Failed to create child task fixture");

    mockAuthenticatedSession(member.user);
    const { app } = createApp();
    const response = await app.request(`/api/task/tasks/${project.id}`);

    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      data: {
        columns: Array<{
          tasks: Array<{
            id: string;
            parent: {
              id: string;
              title: string;
              type: string;
              number: number | null;
            } | null;
          }>;
        }>;
      };
    };
    const listedChild = payload.data.columns
      .flatMap((column) => column.tasks)
      .find((task) => task.id === child.id);

    expect(listedChild?.parent).toEqual({
      id: parent.id,
      title: "Checkout epic",
      type: "epic",
      number: 12,
    });
  });

  it("includes the project slug in the Epic hierarchy response", async () => {
    const member = await createWorkspaceMember();
    const { project, columns } = await createProjectFixture({
      workspaceId: member.workspace.id,
      slug: "delivery",
    });
    const [epic] = await db
      .insert(schema.taskTable)
      .values({
        projectId: project.id,
        title: "Checkout epic",
        status: "to-do",
        columnId: columns.todo.id,
        priority: "high",
        type: "epic",
        number: 12,
        position: 1,
      })
      .returning();

    if (!epic) throw new Error("Failed to create Epic fixture");

    mockAuthenticatedSession(member.user);
    const { app } = createApp();
    const response = await app.request(`/api/task/epics/${project.id}`);

    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      projectSlug: string;
      data: Array<{ id: string; number: number | null }>;
    };

    expect(payload.projectSlug).toBe("delivery");
    expect(payload.data).toContainEqual(
      expect.objectContaining({ id: epic.id, number: 12 }),
    );
  });
});

describe("API integration: project-scoped task references", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("rejects a sprint from another project when creating a task", async () => {
    const member = await createWorkspaceMember();
    const [{ project: sourceProject }, { project: otherProject }] =
      await Promise.all([
        createProjectFixture({
          workspaceId: member.workspace.id,
          name: "Source",
        }),
        createProjectFixture({
          workspaceId: member.workspace.id,
          name: "Other",
        }),
      ]);
    const [otherSprint] = await db
      .insert(schema.sprintTable)
      .values({
        projectId: otherProject.id,
        name: "Other project sprint",
      })
      .returning();

    if (!otherSprint) throw new Error("Failed to create sprint fixture");

    mockAuthenticatedSession(member.user);
    const { app } = createApp();
    const response = await app.request(`/api/task/${sourceProject.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "Cross-project sprint",
        description: "Must not be created",
        priority: "low",
        status: "to-do",
        sprintId: otherSprint.id,
      }),
    });

    expect(response.status).toBe(400);
    await expect(response.text()).resolves.toBe(
      "Sprint does not exist or belongs to another project",
    );
    await expect(
      db.query.taskTable.findFirst({
        where: and(
          eq(schema.taskTable.projectId, sourceProject.id),
          eq(schema.taskTable.title, "Cross-project sprint"),
        ),
      }),
    ).resolves.toBeUndefined();
  });

  it("rejects cross-project parent and sprint references on full update", async () => {
    const member = await createWorkspaceMember();
    const [{ project: sourceProject }, { project: otherProject }] =
      await Promise.all([
        createProjectFixture({
          workspaceId: member.workspace.id,
          name: "Source",
        }),
        createProjectFixture({
          workspaceId: member.workspace.id,
          name: "Other",
        }),
      ]);

    const [task] = await db
      .insert(schema.taskTable)
      .values({
        projectId: sourceProject.id,
        title: "Task to update",
        status: "to-do",
        priority: "low",
        type: "task",
        number: 1,
        position: 1,
      })
      .returning();
    const [otherParent] = await db
      .insert(schema.taskTable)
      .values({
        projectId: otherProject.id,
        title: "Other project epic",
        status: "to-do",
        priority: "low",
        type: "epic",
        number: 1,
        position: 1,
      })
      .returning();
    const [otherSprint] = await db
      .insert(schema.sprintTable)
      .values({
        projectId: otherProject.id,
        name: "Other project sprint",
      })
      .returning();

    if (!task || !otherParent || !otherSprint) {
      throw new Error("Failed to create cross-project fixtures");
    }

    mockAuthenticatedSession(member.user);
    const { app } = createApp();
    const basePayload = {
      title: task.title,
      description: "",
      priority: "low",
      status: "to-do",
      projectId: sourceProject.id,
      position: 1,
      type: "task",
    };

    const parentResponse = await app.request(`/api/task/${task.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...basePayload,
        parentId: otherParent.id,
        sprintId: null,
      }),
    });
    expect(parentResponse.status).toBe(400);
    await expect(parentResponse.text()).resolves.toBe(
      "Parent task must belong to the same project.",
    );

    const sprintResponse = await app.request(`/api/task/${task.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...basePayload,
        parentId: null,
        sprintId: otherSprint.id,
      }),
    });
    expect(sprintResponse.status).toBe(400);
    await expect(sprintResponse.text()).resolves.toBe(
      "Sprint does not exist or belongs to another project",
    );

    const persistedTask = await db.query.taskTable.findFirst({
      where: eq(schema.taskTable.id, task.id),
    });
    expect(persistedTask).toMatchObject({
      projectId: sourceProject.id,
      parentId: null,
      sprintId: null,
    });
  });

  it("does not move or expose task data without destination access", async () => {
    const member = await createWorkspaceMember();
    const { project: sourceProject } = await createProjectFixture({
      workspaceId: member.workspace.id,
      name: "Source",
    });
    const { project: destinationProject } = await createProjectFixture({
      workspaceId: member.workspace.id,
      name: "Private destination",
    });
    const destinationPm = await createUserInWorkspace(
      member.workspace.id,
      "Destination PM",
    );

    await db.insert(schema.projectMemberTable).values({
      projectId: destinationProject.id,
      userId: destinationPm.id,
      role: "pm",
    });
    await db
      .delete(schema.projectMemberTable)
      .where(
        and(
          eq(schema.projectMemberTable.projectId, destinationProject.id),
          eq(schema.projectMemberTable.userId, member.user.id),
        ),
      );

    const [task] = await db
      .insert(schema.taskTable)
      .values({
        projectId: sourceProject.id,
        title: "Secret source task",
        status: "to-do",
        priority: "low",
        number: 1,
        position: 1,
      })
      .returning();
    if (!task) throw new Error("Failed to create task fixture");

    mockAuthenticatedSession(member.user);
    const { app } = createApp();
    const response = await app.request(`/api/task/move/${task.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ destinationProjectId: destinationProject.id }),
    });

    expect(response.status).toBe(403);
    const body = await response.text();
    expect(body).toBe("You do not have permission to access this project");
    expect(body).not.toContain(task.title);

    const persistedTask = await db.query.taskTable.findFirst({
      where: eq(schema.taskTable.id, task.id),
    });
    expect(persistedTask?.projectId).toBe(sourceProject.id);
  });

  it("atomically detaches source-only references when moving a task", async () => {
    const member = await createWorkspaceMember();
    const { project: sourceProject, columns: sourceColumns } =
      await createProjectFixture({
        workspaceId: member.workspace.id,
        name: "Source",
      });
    const { project: destinationProject, columns: destinationColumns } =
      await createProjectFixture({
        workspaceId: member.workspace.id,
        name: "Destination",
      });
    const sourceOnlyUser = await createUserInWorkspace(
      member.workspace.id,
      "Source-only member",
    );

    await db.insert(schema.projectMemberTable).values({
      projectId: sourceProject.id,
      userId: sourceOnlyUser.id,
      role: "member",
    });

    const [sourceSprint] = await db
      .insert(schema.sprintTable)
      .values({
        projectId: sourceProject.id,
        name: "Source sprint",
      })
      .returning();
    const [parent] = await db
      .insert(schema.taskTable)
      .values({
        projectId: sourceProject.id,
        title: "Source epic",
        status: "to-do",
        columnId: sourceColumns.todo.id,
        priority: "low",
        type: "epic",
        number: 1,
        position: 1,
      })
      .returning();

    if (!sourceSprint || !parent) {
      throw new Error("Failed to create source fixtures");
    }

    const [task] = await db
      .insert(schema.taskTable)
      .values({
        projectId: sourceProject.id,
        title: "Story to move",
        status: "to-do",
        columnId: sourceColumns.todo.id,
        priority: "high",
        type: "story",
        parentId: parent.id,
        sprintId: sourceSprint.id,
        userId: sourceOnlyUser.id,
        reporterId: sourceOnlyUser.id,
        number: 2,
        position: 2,
      })
      .returning();
    if (!task) throw new Error("Failed to create task fixture");

    const [child, relatedTask] = await db
      .insert(schema.taskTable)
      .values([
        {
          projectId: sourceProject.id,
          title: "Child task",
          status: "to-do",
          columnId: sourceColumns.todo.id,
          priority: "low",
          type: "task",
          parentId: task.id,
          number: 3,
          position: 3,
        },
        {
          projectId: sourceProject.id,
          title: "Related task",
          status: "to-do",
          columnId: sourceColumns.todo.id,
          priority: "low",
          type: "task",
          number: 4,
          position: 4,
        },
      ])
      .returning();

    if (!child || !relatedTask) {
      throw new Error("Failed to create related task fixtures");
    }

    const [relation] = await db
      .insert(schema.taskRelationTable)
      .values({
        sourceTaskId: task.id,
        targetTaskId: relatedTask.id,
        relationType: "related",
      })
      .returning();
    await db.insert(schema.taskFollowerTable).values([
      { taskId: task.id, userId: sourceOnlyUser.id },
      { taskId: task.id, userId: member.user.id },
    ]);
    const [asset] = await db
      .insert(schema.assetTable)
      .values({
        workspaceId: member.workspace.id,
        projectId: sourceProject.id,
        taskId: task.id,
        objectKey: `task-move-${randomUUID()}`,
        filename: "move.txt",
        mimeType: "text/plain",
        size: 4,
      })
      .returning();
    const [sourceIntegration] = await db
      .insert(schema.integrationTable)
      .values({
        projectId: sourceProject.id,
        type: "github",
        config: "{}",
      })
      .returning();
    const [externalLink] = sourceIntegration
      ? await db
          .insert(schema.externalLinkTable)
          .values({
            taskId: task.id,
            integrationId: sourceIntegration.id,
            resourceType: "issue",
            externalId: "42",
            url: "https://example.com/issues/42",
          })
          .returning()
      : [];

    if (!relation || !asset || !externalLink) {
      throw new Error("Failed to create task relation fixtures");
    }

    mockAuthenticatedSession(member.user);
    const { app } = createApp();
    const response = await app.request(`/api/task/move/${task.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ destinationProjectId: destinationProject.id }),
    });

    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      task: typeof schema.taskTable.$inferSelect;
      sourceProjectId: string;
      destinationProjectId: string;
    };
    expect(payload).toMatchObject({
      sourceProjectId: sourceProject.id,
      destinationProjectId: destinationProject.id,
      task: {
        id: task.id,
        projectId: destinationProject.id,
        columnId: destinationColumns.todo.id,
        parentId: null,
        sprintId: null,
        userId: null,
        reporterId: null,
      },
    });

    const [
      persistedTask,
      persistedChild,
      persistedRelation,
      persistedExternalLink,
      followers,
      movedAsset,
    ] = await Promise.all([
      db.query.taskTable.findFirst({
        where: eq(schema.taskTable.id, task.id),
      }),
      db.query.taskTable.findFirst({
        where: eq(schema.taskTable.id, child.id),
      }),
      db.query.taskRelationTable.findFirst({
        where: eq(schema.taskRelationTable.id, relation.id),
      }),
      db.query.externalLinkTable.findFirst({
        where: eq(schema.externalLinkTable.id, externalLink.id),
      }),
      db
        .select({ userId: schema.taskFollowerTable.userId })
        .from(schema.taskFollowerTable)
        .where(eq(schema.taskFollowerTable.taskId, task.id)),
      db.query.assetTable.findFirst({
        where: eq(schema.assetTable.id, asset.id),
      }),
    ]);

    expect(persistedTask).toMatchObject({
      projectId: destinationProject.id,
      parentId: null,
      sprintId: null,
      userId: null,
      reporterId: null,
    });
    expect(persistedChild).toMatchObject({
      projectId: sourceProject.id,
      parentId: null,
    });
    expect(persistedRelation).toBeUndefined();
    expect(persistedExternalLink).toBeUndefined();
    expect(followers).toEqual([{ userId: member.user.id }]);
    expect(movedAsset?.projectId).toBe(destinationProject.id);
  });
});

describe("API integration: subtask sprint inheritance and cascade", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("inherits parent task sprint on subtask creation", async () => {
    const member = await createWorkspaceMember();
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });

    // Create a sprint
    const [sprint] = await db
      .insert(schema.sprintTable)
      .values({
        projectId: project.id,
        name: "Sprint 1",
      })
      .returning();

    if (!sprint) throw new Error("Failed to create sprint fixture");

    // Create parent task with sprint
    const [parent] = await db
      .insert(schema.taskTable)
      .values({
        projectId: project.id,
        title: "Parent Task",
        status: "to-do",
        sprintId: sprint.id,
        number: 1,
        position: 1,
      })
      .returning();

    if (!parent) throw new Error("Failed to create parent task fixture");

    mockAuthenticatedSession(member.user);
    const { app } = createApp();

    // Create subtask without passing sprintId
    const response = await app.request(`/api/task/${project.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "Subtask",
        description: "",
        priority: "low",
        status: "to-do",
        type: "subtask",
        parentId: parent.id,
      }),
    });

    expect(response.status).toBe(200);
    const createdSubtask = await response.json();
    expect(createdSubtask.sprintId).toBe(sprint.id);

    // Verify in database
    const dbSubtask = await db.query.taskTable.findFirst({
      where: eq(schema.taskTable.id, createdSubtask.id),
    });
    expect(dbSubtask?.sprintId).toBe(sprint.id);
  });
});

describe("API integration: task sprint update audit log", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("creates an audit log when updating task sprint", async () => {
    const member = await createWorkspaceMember();
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });

    const [sprint] = await db
      .insert(schema.sprintTable)
      .values({
        projectId: project.id,
        name: "Test Sprint",
      })
      .returning();

    if (!sprint) throw new Error("Failed to create sprint fixture");

    const [task] = await db
      .insert(schema.taskTable)
      .values({
        projectId: project.id,
        title: "Test Task",
        status: "to-do",
        number: 1,
        position: 1,
      })
      .returning();

    if (!task) throw new Error("Failed to create task fixture");

    mockAuthenticatedSession(member.user);
    const { app } = createApp();

    // Call update sprint endpoint PUT /api/task/sprint/:id
    const response = await app.request(`/api/task/sprint/${task.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sprintId: sprint.id,
      }),
    });

    expect(response.status).toBe(200);

    // Wait for the asynchronous audit log event handlers to complete
    await waitForEventHandlers();

    // Verify in database that sprintId was updated
    const dbTask = await db.query.taskTable.findFirst({
      where: eq(schema.taskTable.id, task.id),
    });
    expect(dbTask?.sprintId).toBe(sprint.id);

    // Verify audit log entry was created
    const auditLog = await db.query.auditLogTable.findFirst({
      where: and(
        eq(schema.auditLogTable.projectId, project.id),
        eq(schema.auditLogTable.action, "task.sprint_changed"),
      ),
    });

    expect(auditLog).toBeDefined();
    expect(auditLog?.entityId).toBe(task.id);
    expect(auditLog?.changes).toEqual([
      {
        field: "sprintId",
        oldValue: null,
        newValue: "Test Sprint",
      },
    ]);
  });
});
