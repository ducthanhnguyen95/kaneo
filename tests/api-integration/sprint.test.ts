import { eq } from "drizzle-orm";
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
});
