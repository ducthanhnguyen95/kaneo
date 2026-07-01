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

describe("API integration: sprints", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("rejects unauthenticated sprint creation", async () => {
    mockAnonymousSession();
    const { app } = createApp();

    const response = await app.request("/api/sprint/project-missing", {
      method: "POST",
    });

    expect(response.status).toBe(401);
    await expect(response.text()).resolves.toBe("Unauthorized");
  });

  it("rejects sprint creation for users outside the workspace", async () => {
    const member = await createWorkspaceMember();
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });

    const outsiderId = "user-sprint-outsider";
    const [outsider] = await db
      .insert(schema.userTable)
      .values({
        id: outsiderId,
        email: `${outsiderId}@example.com`,
        emailVerified: true,
        name: "Sprint Outsider",
      })
      .returning();

    mockAuthenticatedSession(outsider);
    const { app } = createApp();

    const response = await app.request(`/api/sprint/${project.id}`, {
      method: "POST",
    });

    expect(response.status).toBe(403);
    await expect(response.text()).resolves.toBe(
      "You don't have access to this workspace",
    );

    const persisted = await db.query.sprintTable.findFirst({
      where: eq(schema.sprintTable.projectId, project.id),
    });
    expect(persisted).toBeUndefined();
  });

  it("instantly creates a planned sprint with an auto-generated name", async () => {
    const member = await createWorkspaceMember();
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });
    mockAuthenticatedSession(member.user);
    const { app } = createApp();

    const response = await app.request(`/api/sprint/${project.id}`, {
      method: "POST",
    });

    expect(response.status).toBe(200);
    const payload =
      (await response.json()) as typeof schema.sprintTable.$inferSelect;

    expect(payload).toMatchObject({
      projectId: project.id,
      name: `${project.name} Sprint 1`,
      status: "planned",
    });

    const persisted = await db.query.sprintTable.findFirst({
      where: eq(schema.sprintTable.id, payload.id),
    });
    expect(persisted?.status).toBe("planned");
  });

  it("increments the sprint number per project (BR-03)", async () => {
    const member = await createWorkspaceMember();
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });
    mockAuthenticatedSession(member.user);
    const { app } = createApp();

    const first = (await (
      await app.request(`/api/sprint/${project.id}`, { method: "POST" })
    ).json()) as typeof schema.sprintTable.$inferSelect;
    const second = (await (
      await app.request(`/api/sprint/${project.id}`, { method: "POST" })
    ).json()) as typeof schema.sprintTable.$inferSelect;

    expect(first.name).toBe(`${project.name} Sprint 1`);
    expect(second.name).toBe(`${project.name} Sprint 2`);

    // Counter keeps increasing even after a sprint is removed.
    await db
      .delete(schema.sprintTable)
      .where(eq(schema.sprintTable.id, second.id));

    const third = (await (
      await app.request(`/api/sprint/${project.id}`, { method: "POST" })
    ).json()) as typeof schema.sprintTable.$inferSelect;
    expect(third.name).toBe(`${project.name} Sprint 3`);
  });

  it("lists sprints for a project newest-first", async () => {
    const member = await createWorkspaceMember();
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });
    mockAuthenticatedSession(member.user);
    const { app } = createApp();

    await app.request(`/api/sprint/${project.id}`, { method: "POST" });
    await app.request(`/api/sprint/${project.id}`, { method: "POST" });

    const response = await app.request(`/api/sprint/${project.id}`, {
      method: "GET",
    });

    expect(response.status).toBe(200);
    const sprints = (await response.json()) as Array<{ name: string }>;
    expect(sprints).toHaveLength(2);
    expect(sprints[0]?.name).toBe(`${project.name} Sprint 2`);
    expect(sprints[1]?.name).toBe(`${project.name} Sprint 1`);
  });

  it("updates a sprint's name, goal and dates", async () => {
    const member = await createWorkspaceMember();
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });
    mockAuthenticatedSession(member.user);
    const { app } = createApp();

    const created = (await (
      await app.request(`/api/sprint/${project.id}`, { method: "POST" })
    ).json()) as typeof schema.sprintTable.$inferSelect;

    const response = await app.request(`/api/sprint/${created.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Sprint 1 (renamed)",
        goal: "New goal",
        startDate: "2026-06-02",
        endDate: "2026-06-16",
      }),
    });

    expect(response.status).toBe(200);
    const updated =
      (await response.json()) as typeof schema.sprintTable.$inferSelect;
    expect(updated.name).toBe("Sprint 1 (renamed)");
    expect(updated.goal).toBe("New goal");
  });

  it("rejects updating a sprint with an empty name", async () => {
    const member = await createWorkspaceMember();
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });
    mockAuthenticatedSession(member.user);
    const { app } = createApp();

    const created = (await (
      await app.request(`/api/sprint/${project.id}`, { method: "POST" })
    ).json()) as typeof schema.sprintTable.$inferSelect;

    const response = await app.request(`/api/sprint/${created.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "   " }),
    });

    expect(response.status).toBe(400);
  });

  it("rejects updating a sprint when end date is before start date", async () => {
    const member = await createWorkspaceMember();
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });
    mockAuthenticatedSession(member.user);
    const { app } = createApp();

    const created = (await (
      await app.request(`/api/sprint/${project.id}`, { method: "POST" })
    ).json()) as typeof schema.sprintTable.$inferSelect;

    const response = await app.request(`/api/sprint/${created.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        startDate: "2026-06-14",
        endDate: "2026-06-01",
      }),
    });

    expect(response.status).toBe(400);
  });

  it("rejects editing a completed sprint", async () => {
    const member = await createWorkspaceMember();
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });
    mockAuthenticatedSession(member.user);
    const { app } = createApp();

    const [completed] = await db
      .insert(schema.sprintTable)
      .values({
        projectId: project.id,
        name: "Old Sprint",
        status: "completed",
      })
      .returning();

    const response = await app.request(`/api/sprint/${completed.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Try edit" }),
    });

    expect(response.status).toBe(400);
  });

  it("starts a planned sprint successfully when tasks exist", async () => {
    const member = await createWorkspaceMember();
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });
    mockAuthenticatedSession(member.user);
    const { app } = createApp();

    // Create a planned sprint
    const created = (await (
      await app.request(`/api/sprint/${project.id}`, { method: "POST" })
    ).json()) as typeof schema.sprintTable.$inferSelect;

    // Add a task to this sprint
    await db.insert(schema.taskTable).values({
      projectId: project.id,
      title: "Sprint Task",
      sprintId: created.id,
      status: "planned",
    });

    const response = await app.request(`/api/sprint/${created.id}/start`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Sprint 1 Started",
        goal: "Start sprint goal",
      }),
    });

    expect(response.status).toBe(200);
    const updated =
      (await response.json()) as typeof schema.sprintTable.$inferSelect;
    expect(updated.status).toBe("active");
    expect(updated.name).toBe("Sprint 1 Started");
    expect(updated.goal).toBe("Start sprint goal");
  });

  it("rejects starting an empty sprint", async () => {
    const member = await createWorkspaceMember();
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });
    mockAuthenticatedSession(member.user);
    const { app } = createApp();

    // Create a planned sprint
    const created = (await (
      await app.request(`/api/sprint/${project.id}`, { method: "POST" })
    ).json()) as typeof schema.sprintTable.$inferSelect;

    // Do not add any task to the sprint

    const response = await app.request(`/api/sprint/${created.id}/start`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Sprint 1 empty start" }),
    });

    expect(response.status).toBe(400);
    await expect(response.text()).resolves.toContain(
      "Sprint must have at least one task to start",
    );
  });

  it("rejects starting a sprint when another sprint is already active", async () => {
    const member = await createWorkspaceMember();
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });
    mockAuthenticatedSession(member.user);
    const { app } = createApp();

    // Create an active sprint manually
    await db.insert(schema.sprintTable).values({
      projectId: project.id,
      name: "Active Sprint",
      status: "active",
    });

    // Create a planned sprint
    const planned = (await (
      await app.request(`/api/sprint/${project.id}`, { method: "POST" })
    ).json()) as typeof schema.sprintTable.$inferSelect;

    // Add a task to this planned sprint
    await db.insert(schema.taskTable).values({
      projectId: project.id,
      title: "Planned Task",
      sprintId: planned.id,
      status: "planned",
    });

    const response = await app.request(`/api/sprint/${planned.id}/start`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Start another active sprint" }),
    });

    expect(response.status).toBe(400);
    await expect(response.text()).resolves.toContain(
      "An active sprint already exists",
    );
  });

  it("rejects updating start date, end date, or duration of an active sprint", async () => {
    const member = await createWorkspaceMember();
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });
    mockAuthenticatedSession(member.user);
    const { app } = createApp();

    // Create an active sprint
    const [active] = await db
      .insert(schema.sprintTable)
      .values({
        projectId: project.id,
        name: "Active Sprint",
        status: "active",
        startDate: new Date("2026-06-01"),
        endDate: new Date("2026-06-15"),
        duration: "2_weeks",
      })
      .returning();

    // Try to update the start date
    const response1 = await app.request(`/api/sprint/${active.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ startDate: "2026-06-02" }),
    });
    expect(response1.status).toBe(400);
    await expect(response1.text()).resolves.toContain(
      "Cannot update start date",
    );

    // Try to update name (should succeed)
    const response2 = await app.request(`/api/sprint/${active.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Updated Active Sprint Name" }),
    });
    expect(response2.status).toBe(200);
    const updated =
      (await response2.json()) as typeof schema.sprintTable.$inferSelect;
    expect(updated.name).toBe("Updated Active Sprint Name");
  });

  describe("complete sprint", () => {
    it("completes a sprint immediately if all tasks are in final columns", async () => {
      const member = await createWorkspaceMember();
      const { project } = await createProjectFixture({
        workspaceId: member.workspace.id,
      });
      mockAuthenticatedSession(member.user);
      const { app } = createApp();

      // Create an active sprint
      const [sprint] = await db
        .insert(schema.sprintTable)
        .values({
          projectId: project.id,
          name: "Active Sprint",
          status: "active",
        })
        .returning();

      // Create a done task (in 'done' column having isFinal: true)
      const [doneCol] = await db
        .select()
        .from(schema.columnTable)
        .where(
          and(
            eq(schema.columnTable.projectId, project.id),
            eq(schema.columnTable.isFinal, true),
          ),
        );

      await db.insert(schema.taskTable).values({
        projectId: project.id,
        title: "Done Task",
        sprintId: sprint.id,
        status: doneCol.slug,
        columnId: doneCol.id,
      });

      const response = await app.request(`/api/sprint/${sprint.id}/complete`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });

      expect(response.status).toBe(200);
      const updated =
        (await response.json()) as typeof schema.sprintTable.$inferSelect;
      expect(updated.status).toBe("completed");
    });

    it("completes a sprint and moves incomplete tasks to backlog while preserving status/column", async () => {
      const member = await createWorkspaceMember();
      const { project } = await createProjectFixture({
        workspaceId: member.workspace.id,
      });
      mockAuthenticatedSession(member.user);
      const { app } = createApp();

      const [sprint] = await db
        .insert(schema.sprintTable)
        .values({
          projectId: project.id,
          name: "Active Sprint",
          status: "active",
        })
        .returning();

      // Create a task that is not in a final column (e.g. status "in-progress", isFinal: false)
      const [inProgressCol] = await db
        .select()
        .from(schema.columnTable)
        .where(
          and(
            eq(schema.columnTable.projectId, project.id),
            eq(schema.columnTable.slug, "in-progress"),
          ),
        );

      const [task] = await db
        .insert(schema.taskTable)
        .values({
          projectId: project.id,
          title: "In Progress Task",
          sprintId: sprint.id,
          status: inProgressCol.slug,
          columnId: inProgressCol.id,
        })
        .returning();

      const response = await app.request(`/api/sprint/${sprint.id}/complete`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ destinationSprintId: null }),
      });

      expect(response.status).toBe(200);
      const updatedSprint =
        (await response.json()) as typeof schema.sprintTable.$inferSelect;
      expect(updatedSprint.status).toBe("completed");

      // Verify task's sprintId is null (moved to backlog) and status/column are preserved (BR-17)
      const [updatedTask] = await db
        .select()
        .from(schema.taskTable)
        .where(eq(schema.taskTable.id, task.id));
      expect(updatedTask.sprintId).toBeNull();
      expect(updatedTask.status).toBe("in-progress");
      expect(updatedTask.columnId).toBe(inProgressCol.id);
    });

    it("completes a sprint and moves incomplete tasks to another planned sprint", async () => {
      const member = await createWorkspaceMember();
      const { project } = await createProjectFixture({
        workspaceId: member.workspace.id,
      });
      mockAuthenticatedSession(member.user);
      const { app } = createApp();

      const [sprint] = await db
        .insert(schema.sprintTable)
        .values({
          projectId: project.id,
          name: "Active Sprint",
          status: "active",
        })
        .returning();

      const [plannedSprint] = await db
        .insert(schema.sprintTable)
        .values({
          projectId: project.id,
          name: "Planned Sprint",
          status: "planned",
        })
        .returning();

      // Create incomplete task
      const [task] = await db
        .insert(schema.taskTable)
        .values({
          projectId: project.id,
          title: "Incomplete Task",
          sprintId: sprint.id,
          status: "to-do",
        })
        .returning();

      const response = await app.request(`/api/sprint/${sprint.id}/complete`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ destinationSprintId: plannedSprint.id }),
      });

      expect(response.status).toBe(200);
      const updatedSprint =
        (await response.json()) as typeof schema.sprintTable.$inferSelect;
      expect(updatedSprint.status).toBe("completed");

      // Verify task's sprintId is updated to plannedSprint.id
      const [updatedTask] = await db
        .select()
        .from(schema.taskTable)
        .where(eq(schema.taskTable.id, task.id));
      expect(updatedTask.sprintId).toBe(plannedSprint.id);
    });

    it("rejects completing a non-active sprint", async () => {
      const member = await createWorkspaceMember();
      const { project } = await createProjectFixture({
        workspaceId: member.workspace.id,
      });
      mockAuthenticatedSession(member.user);
      const { app } = createApp();

      const [sprint] = await db
        .insert(schema.sprintTable)
        .values({
          projectId: project.id,
          name: "Planned Sprint",
          status: "planned",
        })
        .returning();

      const response = await app.request(`/api/sprint/${sprint.id}/complete`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });

      expect(response.status).toBe(400);
      await expect(response.text()).resolves.toContain(
        "Only active sprints can be completed",
      );
    });
  });

  describe("delete sprint", () => {
    it("deletes an empty planned sprint successfully", async () => {
      const member = await createWorkspaceMember();
      const { project } = await createProjectFixture({
        workspaceId: member.workspace.id,
      });
      mockAuthenticatedSession(member.user);
      const { app } = createApp();

      const [sprint] = await db
        .insert(schema.sprintTable)
        .values({
          projectId: project.id,
          name: "Planned Empty Sprint",
          status: "planned",
        })
        .returning();

      const response = await app.request(`/api/sprint/${sprint.id}`, {
        method: "DELETE",
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as { success: boolean };
      expect(body.success).toBe(true);

      const [dbSprint] = await db
        .select()
        .from(schema.sprintTable)
        .where(eq(schema.sprintTable.id, sprint.id));
      expect(dbSprint).toBeDefined();
      expect(dbSprint.deletedAt).not.toBeNull();
    });

    it("excludes soft-deleted sprints from the list of sprints", async () => {
      const member = await createWorkspaceMember();
      const { project } = await createProjectFixture({
        workspaceId: member.workspace.id,
      });
      mockAuthenticatedSession(member.user);
      const { app } = createApp();

      const [sprint] = await db
        .insert(schema.sprintTable)
        .values({
          projectId: project.id,
          name: "Soft Deleted Sprint",
          status: "planned",
          deletedAt: new Date(),
        })
        .returning();

      const response = await app.request(`/api/sprint/${project.id}`, {
        method: "GET",
      });

      expect(response.status).toBe(200);
      const list = (await response.json()) as Array<{ id: string }>;
      expect(list.some((s) => s.id === sprint.id)).toBe(false);
    });

    it("rejects deleting a planned sprint that contains issues", async () => {
      const member = await createWorkspaceMember();
      const { project } = await createProjectFixture({
        workspaceId: member.workspace.id,
      });
      mockAuthenticatedSession(member.user);
      const { app } = createApp();

      const [sprint] = await db
        .insert(schema.sprintTable)
        .values({
          projectId: project.id,
          name: "Planned Non-Empty Sprint",
          status: "planned",
        })
        .returning();

      await db.insert(schema.taskTable).values({
        projectId: project.id,
        title: "Task in Sprint",
        sprintId: sprint.id,
        status: "to-do",
      });

      const response = await app.request(`/api/sprint/${sprint.id}`, {
        method: "DELETE",
      });

      expect(response.status).toBe(400);
      await expect(response.text()).resolves.toContain(
        "Sprint is not empty and cannot be deleted",
      );
    });

    it("rejects deleting an active sprint", async () => {
      const member = await createWorkspaceMember();
      const { project } = await createProjectFixture({
        workspaceId: member.workspace.id,
      });
      mockAuthenticatedSession(member.user);
      const { app } = createApp();

      const [sprint] = await db
        .insert(schema.sprintTable)
        .values({
          projectId: project.id,
          name: "Active Sprint",
          status: "active",
        })
        .returning();

      const response = await app.request(`/api/sprint/${sprint.id}`, {
        method: "DELETE",
      });

      expect(response.status).toBe(400);
      await expect(response.text()).resolves.toContain(
        "Only planned sprints can be deleted",
      );
    });
  });
});
