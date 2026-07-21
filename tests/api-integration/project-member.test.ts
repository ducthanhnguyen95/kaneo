import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import db, { schema } from "../../apps/api/src/database";
import { createApp } from "../../apps/api/src/index";
import { mockAuthenticatedSession } from "./helpers/auth";
import { resetTestDatabase } from "./helpers/database";
import { createWorkspaceMember } from "./helpers/fixtures";

async function addWorkspaceUser(
  workspaceId: string,
  role = "member",
  name = "Additional Member",
) {
  const id = `user-${randomUUID()}`;
  const [user] = await db
    .insert(schema.userTable)
    .values({
      id,
      email: `${id}@example.com`,
      emailVerified: true,
      name,
    })
    .returning();

  const [membership] = await db
    .insert(schema.workspaceUserTable)
    .values({
      workspaceId,
      userId: user.id,
      role,
      joinedAt: new Date(),
    })
    .returning();

  return { user, membership };
}

async function createProject(
  app: ReturnType<typeof createApp>["app"],
  workspaceId: string,
) {
  const response = await app.request("/api/project", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      workspaceId,
      name: "Member-managed Project",
      icon: "FolderKanban",
      slug: `project-${randomUUID()}`,
    }),
  });

  expect(response.status).toBe(200);
  return (await response.json()) as { id: string };
}

describe("API integration: project members", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("adds the creator as PM and supports listing and bulk member addition", async () => {
    const creator = await createWorkspaceMember();
    const candidate = await addWorkspaceUser(
      creator.workspace.id,
      "member",
      "Design Partner",
    );
    const teamId = `team-${randomUUID()}`;
    await db.insert(schema.teamTable).values({
      id: teamId,
      name: "Design",
      workspaceId: creator.workspace.id,
      createdAt: new Date(),
    });
    await db.insert(schema.teamMemberTable).values({
      id: `team-member-${randomUUID()}`,
      teamId,
      userId: candidate.user.id,
    });

    mockAuthenticatedSession(creator.user);
    const { app } = createApp();
    const project = await createProject(app, creator.workspace.id);

    const availableResponse = await app.request(
      `/api/project/${project.id}/members/available`,
    );
    expect(availableResponse.status).toBe(200);
    await expect(availableResponse.json()).resolves.toEqual([
      expect.objectContaining({
        userId: candidate.user.id,
        teams: [{ id: teamId, name: "Design" }],
      }),
    ]);

    const addResponse = await app.request(
      `/api/project/${project.id}/members`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userIds: [candidate.user.id] }),
      },
    );
    expect(addResponse.status).toBe(201);
    await expect(addResponse.json()).resolves.toEqual({
      added: [
        expect.objectContaining({
          userId: candidate.user.id,
          role: "member",
          teams: [{ id: teamId, name: "Design" }],
        }),
      ],
    });

    const listResponse = await app.request(
      `/api/project/${project.id}/members`,
    );
    expect(listResponse.status).toBe(200);
    const list = (await listResponse.json()) as {
      members: Array<{ userId: string; role: string }>;
      currentUserRole: string | null;
      canManage: boolean;
      pmCount: number;
    };
    expect(list).toMatchObject({
      currentUserRole: "pm",
      canManage: true,
      pmCount: 1,
    });
    expect(list.members).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ userId: creator.user.id, role: "pm" }),
        expect.objectContaining({ userId: candidate.user.id, role: "member" }),
      ]),
    );
  });

  it("allows PM transfer while rejecting removal or demotion of the last PM", async () => {
    const creator = await createWorkspaceMember();
    const successor = await addWorkspaceUser(creator.workspace.id);
    mockAuthenticatedSession(creator.user);
    const { app } = createApp();
    const project = await createProject(app, creator.workspace.id);

    await app.request(`/api/project/${project.id}/members`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userIds: [successor.user.id] }),
    });

    const promoteResponse = await app.request(
      `/api/project/${project.id}/members/${successor.user.id}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: "pm" }),
      },
    );
    expect(promoteResponse.status).toBe(200);

    const demoteCreatorResponse = await app.request(
      `/api/project/${project.id}/members/${creator.user.id}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: "member" }),
      },
    );
    expect(demoteCreatorResponse.status).toBe(200);

    mockAuthenticatedSession(successor.user);
    const removeLastPmResponse = await app.request(
      `/api/project/${project.id}/members/${successor.user.id}`,
      { method: "DELETE" },
    );
    expect(removeLastPmResponse.status).toBe(409);

    const demoteLastPmResponse = await app.request(
      `/api/project/${project.id}/members/${successor.user.id}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: "member" }),
      },
    );
    expect(demoteLastPmResponse.status).toBe(409);
  });

  it("filters project lists for members but lets workspace owners override", async () => {
    const creator = await createWorkspaceMember();
    const outsider = await addWorkspaceUser(creator.workspace.id);
    const owner = await addWorkspaceUser(
      creator.workspace.id,
      "owner",
      "Owner",
    );
    mockAuthenticatedSession(creator.user);
    const { app } = createApp();
    const project = await createProject(app, creator.workspace.id);

    mockAuthenticatedSession(outsider.user);
    const outsiderResponse = await app.request(
      `/api/project?workspaceId=${creator.workspace.id}`,
    );
    expect(outsiderResponse.status).toBe(200);
    await expect(outsiderResponse.json()).resolves.toEqual([]);

    mockAuthenticatedSession(owner.user);
    const ownerResponse = await app.request(
      `/api/project?workspaceId=${creator.workspace.id}`,
    );
    expect(ownerResponse.status).toBe(200);
    await expect(ownerResponse.json()).resolves.toEqual([
      expect.objectContaining({
        id: project.id,
        projectRole: null,
        canManage: true,
      }),
    ]);

    const memberListResponse = await app.request(
      `/api/project/${project.id}/members`,
    );
    await expect(memberListResponse.json()).resolves.toEqual(
      expect.objectContaining({ currentUserRole: null, canManage: true }),
    );

    const workspaceMembersResponse = await app.request(
      `/api/workspace/${creator.workspace.id}/members`,
    );
    expect(workspaceMembersResponse.status).toBe(200);
    const workspaceMembers = (await workspaceMembersResponse.json()) as Array<{
      userId: string;
      projectCount: number;
    }>;
    expect(workspaceMembers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          userId: creator.user.id,
          projectCount: 1,
        }),
        expect.objectContaining({ userId: owner.user.id, projectCount: 0 }),
        expect.objectContaining({ userId: outsider.user.id, projectCount: 0 }),
      ]),
    );
  });

  it("promotes a replacement and cleans access when a workspace member leaves", async () => {
    const creator = await createWorkspaceMember();
    const owner = await addWorkspaceUser(
      creator.workspace.id,
      "owner",
      "Owner",
    );
    mockAuthenticatedSession(creator.user);
    const { app } = createApp();
    const project = await createProject(app, creator.workspace.id);

    await db
      .delete(schema.workspaceUserTable)
      .where(eq(schema.workspaceUserTable.id, creator.membership.id));

    const memberships = await db
      .select({
        userId: schema.projectMemberTable.userId,
        role: schema.projectMemberTable.role,
      })
      .from(schema.projectMemberTable)
      .where(eq(schema.projectMemberTable.projectId, project.id));

    expect(memberships).toEqual([{ userId: owner.user.id, role: "pm" }]);

    const staleMembership = await db.query.projectMemberTable.findFirst({
      where: and(
        eq(schema.projectMemberTable.projectId, project.id),
        eq(schema.projectMemberTable.userId, creator.user.id),
      ),
    });
    expect(staleMembership).toBeUndefined();
  });

  it("allows project deletion to cascade its final PM membership", async () => {
    const creator = await createWorkspaceMember();
    mockAuthenticatedSession(creator.user);
    const { app } = createApp();
    const project = await createProject(app, creator.workspace.id);

    const response = await app.request(`/api/project/${project.id}`, {
      method: "DELETE",
    });
    expect(response.status).toBe(200);

    const membership = await db.query.projectMemberTable.findFirst({
      where: eq(schema.projectMemberTable.projectId, project.id),
    });
    expect(membership).toBeUndefined();
  });
});
