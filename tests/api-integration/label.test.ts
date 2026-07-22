import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import db, { schema } from "../../apps/api/src/database";
import { createApp } from "../../apps/api/src/index";
import { mockAnonymousSession, mockAuthenticatedSession } from "./helpers/auth";
import { resetTestDatabase } from "./helpers/database";
import {
  createProjectFixture,
  createWorkspaceMember,
} from "./helpers/fixtures";

async function addWorkspaceUser(workspaceId: string, role = "member") {
  const userId = `user-${randomUUID()}`;
  const [user] = await db
    .insert(schema.userTable)
    .values({
      id: userId,
      email: `${userId}@example.com`,
      emailVerified: true,
      name: "Additional Label User",
    })
    .returning();

  await db.insert(schema.workspaceUserTable).values({
    workspaceId,
    userId: user.id,
    role,
    joinedAt: new Date(),
  });

  return user;
}

async function createHiddenProject(workspaceId: string, pmUserId: string) {
  return db.transaction(async (tx) => {
    const [project] = await tx
      .insert(schema.projectTable)
      .values({
        workspaceId,
        name: "Hidden Label Project",
        icon: "Folder",
        slug: `hidden-label-project-${randomUUID()}`,
      })
      .returning();

    await tx.insert(schema.projectMemberTable).values({
      projectId: project.id,
      userId: pmUserId,
      role: "pm",
    });

    return project;
  });
}

async function createTask(projectId: string, title: string, number: number) {
  const [task] = await db
    .insert(schema.taskTable)
    .values({
      projectId,
      title,
      status: "to-do",
      number,
      position: number,
    })
    .returning();

  return task;
}

describe("API integration: labels", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("rejects unauthenticated label creation", async () => {
    mockAnonymousSession();
    const { app } = createApp();

    const response = await app.request("/api/label", {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "Bug",
        color: "#ff0000",
        workspaceId: "workspace-missing",
      }),
    });

    expect(response.status).toBe(401);
    await expect(response.text()).resolves.toBe("Unauthorized");
  });

  it("creates a label in a workspace for a member", async () => {
    const member = await createWorkspaceMember();
    mockAuthenticatedSession(member.user);
    const { app } = createApp();

    const response = await app.request("/api/label", {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "Bug",
        color: "#ef4444",
        workspaceId: member.workspace.id,
      }),
    });

    expect(response.status).toBe(200);
    const payload =
      (await response.json()) as typeof schema.labelTable.$inferSelect;

    expect(payload).toMatchObject({
      workspaceId: member.workspace.id,
      name: "Bug",
      color: "#ef4444",
    });

    const persisted = await db.query.labelTable.findFirst({
      where: eq(schema.labelTable.id, payload.id),
    });

    expect(persisted).toMatchObject({
      id: payload.id,
      workspaceId: member.workspace.id,
      name: "Bug",
      color: "#ef4444",
    });
  });

  it("rejects label creation for users outside the workspace", async () => {
    const member = await createWorkspaceMember();
    const outsiderId = "user-label-outsider";

    const [outsider] = await db
      .insert(schema.userTable)
      .values({
        id: outsiderId,
        email: `${outsiderId}@example.com`,
        emailVerified: true,
        name: "Label Outsider",
      })
      .returning();

    mockAuthenticatedSession(outsider);
    const { app } = createApp();

    const response = await app.request("/api/label", {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "Blocked",
        color: "#6b7280",
        workspaceId: member.workspace.id,
      }),
    });

    expect(response.status).toBe(403);
    await expect(response.text()).resolves.toBe(
      "You don't have access to this workspace",
    );

    const persisted = await db.query.labelTable.findFirst({
      where: eq(schema.labelTable.name, "Blocked"),
    });

    expect(persisted).toBeUndefined();
  });

  it("lists catalog and visible task labels without leaking hidden projects", async () => {
    const member = await createWorkspaceMember();
    const { project: visibleProject } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });
    const hiddenPm = await addWorkspaceUser(member.workspace.id);
    const hiddenProject = await createHiddenProject(
      member.workspace.id,
      hiddenPm.id,
    );
    const visibleTask = await createTask(visibleProject.id, "Visible task", 1);
    const hiddenTask = await createTask(hiddenProject.id, "Hidden task", 1);

    const [catalogLabel, visibleLabel, hiddenLabel] = await db
      .insert(schema.labelTable)
      .values([
        {
          name: "Catalog",
          color: "gray",
          workspaceId: member.workspace.id,
        },
        {
          name: "Visible",
          color: "green",
          workspaceId: member.workspace.id,
          taskId: visibleTask.id,
        },
        {
          name: "Secret",
          color: "red",
          workspaceId: member.workspace.id,
          taskId: hiddenTask.id,
        },
      ])
      .returning();

    mockAuthenticatedSession(member.user);
    const { app } = createApp();
    const response = await app.request(
      `/api/label/workspace/${member.workspace.id}`,
    );

    expect(response.status).toBe(200);
    const labels = (await response.json()) as Array<{ id: string }>;
    expect(labels.map((label) => label.id)).toEqual(
      expect.arrayContaining([catalogLabel.id, visibleLabel.id]),
    );
    expect(labels.map((label) => label.id)).not.toContain(hiddenLabel.id);
  });

  it("authorizes both projects when attaching a task label", async () => {
    const member = await createWorkspaceMember();
    const { project: visibleProject } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });
    const hiddenPm = await addWorkspaceUser(member.workspace.id);
    const hiddenProject = await createHiddenProject(
      member.workspace.id,
      hiddenPm.id,
    );
    const targetTask = await createTask(visibleProject.id, "Target task", 1);
    const hiddenTask = await createTask(hiddenProject.id, "Hidden task", 1);
    const [hiddenLabel] = await db
      .insert(schema.labelTable)
      .values({
        name: "Secret",
        color: "red",
        workspaceId: member.workspace.id,
        taskId: hiddenTask.id,
      })
      .returning();

    mockAuthenticatedSession(member.user);
    const { app } = createApp();
    const response = await app.request(`/api/label/${hiddenLabel.id}/task`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ taskId: targetTask.id }),
    });

    expect(response.status).toBe(403);
    const persistedSource = await db.query.labelTable.findFirst({
      where: eq(schema.labelTable.id, hiddenLabel.id),
    });
    const leakedAssignment = await db.query.labelTable.findFirst({
      where: and(
        eq(schema.labelTable.taskId, targetTask.id),
        eq(schema.labelTable.name, hiddenLabel.name),
      ),
    });
    expect(persistedSource?.taskId).toBe(hiddenTask.id);
    expect(leakedAssignment).toBeUndefined();
  });

  it("rejects a hidden task-label before creating a task", async () => {
    const member = await createWorkspaceMember();
    const { project: visibleProject } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });
    const hiddenPm = await addWorkspaceUser(member.workspace.id);
    const hiddenProject = await createHiddenProject(
      member.workspace.id,
      hiddenPm.id,
    );
    const hiddenTask = await createTask(hiddenProject.id, "Hidden task", 1);
    const [hiddenLabel] = await db
      .insert(schema.labelTable)
      .values({
        name: "Secret",
        color: "red",
        workspaceId: member.workspace.id,
        taskId: hiddenTask.id,
      })
      .returning();

    mockAuthenticatedSession(member.user);
    const { app } = createApp();
    const response = await app.request(`/api/task/${visibleProject.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "Must not be persisted",
        description: "",
        priority: "low",
        status: "to-do",
        labelIds: [hiddenLabel.id],
      }),
    });

    expect(response.status).toBe(403);
    await expect(
      db.query.taskTable.findFirst({
        where: and(
          eq(schema.taskTable.projectId, visibleProject.id),
          eq(schema.taskTable.title, "Must not be persisted"),
        ),
      }),
    ).resolves.toBeUndefined();
  });

  it("rejects a hidden task-label in a bulk task update", async () => {
    const member = await createWorkspaceMember();
    const { project: visibleProject } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });
    const hiddenPm = await addWorkspaceUser(member.workspace.id);
    const hiddenProject = await createHiddenProject(
      member.workspace.id,
      hiddenPm.id,
    );
    const visibleTask = await createTask(visibleProject.id, "Visible task", 1);
    const hiddenTask = await createTask(hiddenProject.id, "Hidden task", 1);
    const [hiddenLabel] = await db
      .insert(schema.labelTable)
      .values({
        name: "Secret",
        color: "red",
        workspaceId: member.workspace.id,
        taskId: hiddenTask.id,
      })
      .returning();

    mockAuthenticatedSession(member.user);
    const { app } = createApp();
    const response = await app.request("/api/task/bulk", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        taskIds: [visibleTask.id],
        operation: "addLabel",
        value: hiddenLabel.id,
      }),
    });

    expect(response.status).toBe(403);
    await expect(
      db.query.labelTable.findFirst({
        where: and(
          eq(schema.labelTable.taskId, visibleTask.id),
          eq(schema.labelTable.name, hiddenLabel.name),
        ),
      }),
    ).resolves.toBeUndefined();
  });

  it("clones a label assignment instead of moving its source row", async () => {
    const member = await createWorkspaceMember();
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });
    const sourceTask = await createTask(project.id, "Source task", 1);
    const targetTask = await createTask(project.id, "Target task", 2);
    const [sourceLabel] = await db
      .insert(schema.labelTable)
      .values({
        name: "Bug",
        color: "red",
        workspaceId: member.workspace.id,
        taskId: sourceTask.id,
      })
      .returning();

    mockAuthenticatedSession(member.user);
    const { app } = createApp();
    const response = await app.request(`/api/label/${sourceLabel.id}/task`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ taskId: targetTask.id }),
    });

    expect(response.status).toBe(200);
    const assignment = (await response.json()) as {
      id: string;
      taskId: string | null;
    };
    expect(assignment).toMatchObject({ taskId: targetTask.id });
    expect(assignment.id).not.toBe(sourceLabel.id);

    const persistedSource = await db.query.labelTable.findFirst({
      where: eq(schema.labelTable.id, sourceLabel.id),
    });
    expect(persistedSource?.taskId).toBe(sourceTask.id);
  });

  it("limits workspace-wide catalog mutations to owners and admins", async () => {
    const member = await createWorkspaceMember();
    const { project: visibleProject } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });
    const hiddenPm = await addWorkspaceUser(member.workspace.id);
    const hiddenProject = await createHiddenProject(
      member.workspace.id,
      hiddenPm.id,
    );
    const visibleTask = await createTask(visibleProject.id, "Visible task", 1);
    const hiddenTask = await createTask(hiddenProject.id, "Hidden task", 1);
    const [catalogLabel, visibleLabel, hiddenLabel] = await db
      .insert(schema.labelTable)
      .values([
        {
          name: "Bug",
          color: "red",
          workspaceId: member.workspace.id,
        },
        {
          name: "Bug",
          color: "red",
          workspaceId: member.workspace.id,
          taskId: visibleTask.id,
        },
        {
          name: "Bug",
          color: "red",
          workspaceId: member.workspace.id,
          taskId: hiddenTask.id,
        },
      ])
      .returning();

    mockAuthenticatedSession(member.user);
    const { app } = createApp();
    const updateCatalogResponse = await app.request(
      `/api/label/${catalogLabel.id}`,
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Global", color: "green" }),
      },
    );
    const deleteCatalogResponse = await app.request(
      `/api/label/${catalogLabel.id}/all`,
      { method: "DELETE" },
    );

    expect(updateCatalogResponse.status).toBe(403);
    expect(deleteCatalogResponse.status).toBe(403);

    const updateVisibleAssignmentResponse = await app.request(
      `/api/label/${visibleLabel.id}`,
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Local", color: "green" }),
      },
    );
    expect(updateVisibleAssignmentResponse.status).toBe(200);

    const [persistedCatalog, persistedVisible, persistedHidden] =
      await Promise.all(
        [catalogLabel.id, visibleLabel.id, hiddenLabel.id].map((id) =>
          db.query.labelTable.findFirst({
            where: eq(schema.labelTable.id, id),
          }),
        ),
      );
    expect(persistedCatalog).toMatchObject({ name: "Bug", color: "red" });
    expect(persistedVisible).toMatchObject({ name: "Local", color: "green" });
    expect(persistedHidden).toMatchObject({ name: "Bug", color: "red" });
  });
});
