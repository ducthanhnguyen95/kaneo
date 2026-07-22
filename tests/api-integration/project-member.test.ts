import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import db, { schema } from "../../apps/api/src/database";
import { createApp } from "../../apps/api/src/index";
import { getDatabaseDomainError } from "../../apps/api/src/utils/api-domain-error";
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

async function expectDatabaseDomainError(
  operation: Promise<unknown>,
  expectedCode: string,
) {
  try {
    await operation;
    throw new Error(`Expected database error ${expectedCode}`);
  } catch (error) {
    expect(getDatabaseDomainError(error)?.code).toBe(expectedCode);
  }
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

    const addedAudit = await db.query.auditLogTable.findFirst({
      where: and(
        eq(schema.auditLogTable.projectId, project.id),
        eq(schema.auditLogTable.action, "project.member_added"),
        eq(schema.auditLogTable.entityName, candidate.user.name),
      ),
    });
    expect(addedAudit).toMatchObject({
      userId: creator.user.id,
      entityType: "project",
    });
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
    await expect(removeLastPmResponse.json()).resolves.toEqual({
      code: "PROJECT_LAST_PM",
      message: "Assign another PM before changing or removing the last PM",
    });

    const demoteLastPmResponse = await app.request(
      `/api/project/${project.id}/members/${successor.user.id}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: "member" }),
      },
    );
    expect(demoteLastPmResponse.status).toBe(409);
    await expect(demoteLastPmResponse.json()).resolves.toEqual({
      code: "PROJECT_LAST_PM",
      message: "Assign another PM before changing or removing the last PM",
    });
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

    const columns = await db
      .select({
        id: schema.columnTable.id,
        isFinal: schema.columnTable.isFinal,
      })
      .from(schema.columnTable)
      .where(eq(schema.columnTable.projectId, project.id));
    const activeColumn = columns.find((column) => !column.isFinal);
    const finalColumn = columns.find((column) => column.isFinal);
    if (!activeColumn || !finalColumn)
      throw new Error("Missing project columns");

    const [activeTask, completedTask] = await db
      .insert(schema.taskTable)
      .values([
        {
          projectId: project.id,
          title: "Active assignment",
          status: "to-do",
          columnId: activeColumn.id,
          userId: creator.user.id,
          number: 1,
          position: 1,
        },
        {
          projectId: project.id,
          title: "Completed assignment",
          status: "done",
          columnId: finalColumn.id,
          userId: creator.user.id,
          number: 2,
          position: 2,
        },
      ])
      .returning();
    await db.insert(schema.taskFollowerTable).values([
      { taskId: activeTask.id, userId: creator.user.id },
      { taskId: completedTask.id, userId: creator.user.id },
    ]);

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

    const [persistedActiveTask, persistedCompletedTask, followers, audits] =
      await Promise.all([
        db.query.taskTable.findFirst({
          where: eq(schema.taskTable.id, activeTask.id),
        }),
        db.query.taskTable.findFirst({
          where: eq(schema.taskTable.id, completedTask.id),
        }),
        db
          .select()
          .from(schema.taskFollowerTable)
          .where(eq(schema.taskFollowerTable.userId, creator.user.id)),
        db
          .select({ action: schema.auditLogTable.action })
          .from(schema.auditLogTable)
          .where(eq(schema.auditLogTable.projectId, project.id)),
      ]);
    expect(persistedActiveTask?.userId).toBeNull();
    expect(persistedCompletedTask?.userId).toBe(creator.user.id);
    expect(followers).toEqual([]);
    expect(audits.map((audit) => audit.action)).toEqual(
      expect.arrayContaining([
        "project.member_removed",
        "project.member_role_changed",
      ]),
    );
  });

  it("cleans active assignments only when project access is actually revoked", async () => {
    const creator = await createWorkspaceMember();
    const member = await addWorkspaceUser(creator.workspace.id);
    const owner = await addWorkspaceUser(
      creator.workspace.id,
      "owner",
      "Override Owner",
    );
    mockAuthenticatedSession(creator.user);
    const { app } = createApp();
    const project = await createProject(app, creator.workspace.id);

    await app.request(`/api/project/${project.id}/members`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userIds: [member.user.id, owner.user.id] }),
    });

    const [column] = await db
      .select({ id: schema.columnTable.id })
      .from(schema.columnTable)
      .where(
        and(
          eq(schema.columnTable.projectId, project.id),
          eq(schema.columnTable.isFinal, false),
        ),
      )
      .limit(1);
    const [memberTask, ownerTask] = await db
      .insert(schema.taskTable)
      .values([
        {
          projectId: project.id,
          title: "Member task",
          status: "to-do",
          columnId: column.id,
          userId: member.user.id,
          number: 1,
          position: 1,
        },
        {
          projectId: project.id,
          title: "Owner task",
          status: "to-do",
          columnId: column.id,
          userId: owner.user.id,
          number: 2,
          position: 2,
        },
      ])
      .returning();
    await db.insert(schema.taskFollowerTable).values([
      { taskId: memberTask.id, userId: member.user.id },
      { taskId: ownerTask.id, userId: owner.user.id },
    ]);

    const memberResponse = await app.request(
      `/api/project/${project.id}/members/${member.user.id}`,
      { method: "DELETE" },
    );
    expect(memberResponse.status).toBe(200);
    await expect(memberResponse.json()).resolves.toEqual({
      success: true,
      accessRevoked: true,
    });

    const ownerResponse = await app.request(
      `/api/project/${project.id}/members/${owner.user.id}`,
      { method: "DELETE" },
    );
    expect(ownerResponse.status).toBe(200);
    await expect(ownerResponse.json()).resolves.toEqual({
      success: true,
      accessRevoked: false,
    });

    const [persistedMemberTask, persistedOwnerTask, followers] =
      await Promise.all([
        db.query.taskTable.findFirst({
          where: eq(schema.taskTable.id, memberTask.id),
        }),
        db.query.taskTable.findFirst({
          where: eq(schema.taskTable.id, ownerTask.id),
        }),
        db
          .select({ userId: schema.taskFollowerTable.userId })
          .from(schema.taskFollowerTable)
          .where(
            and(
              eq(schema.taskFollowerTable.taskId, ownerTask.id),
              eq(schema.taskFollowerTable.userId, owner.user.id),
            ),
          ),
      ]);
    expect(persistedMemberTask?.userId).toBeNull();
    expect(persistedOwnerTask?.userId).toBe(owner.user.id);
    expect(followers).toEqual([{ userId: owner.user.id }]);
  });

  it("cleans override-only task references when an owner is demoted", async () => {
    const owner = await createWorkspaceMember({ role: "owner" });
    const projectPm = await addWorkspaceUser(owner.workspace.id);
    mockAuthenticatedSession(projectPm.user);
    const { app } = createApp();
    const project = await createProject(app, owner.workspace.id);

    const [column] = await db
      .select({ id: schema.columnTable.id })
      .from(schema.columnTable)
      .where(
        and(
          eq(schema.columnTable.projectId, project.id),
          eq(schema.columnTable.isFinal, false),
        ),
      )
      .limit(1);
    const [task] = await db
      .insert(schema.taskTable)
      .values({
        projectId: project.id,
        title: "Owner override assignment",
        status: "to-do",
        columnId: column.id,
        userId: owner.user.id,
        number: 1,
        position: 1,
      })
      .returning();
    await db.insert(schema.taskFollowerTable).values({
      taskId: task.id,
      userId: owner.user.id,
    });

    await db
      .update(schema.workspaceUserTable)
      .set({ role: "member" })
      .where(eq(schema.workspaceUserTable.id, owner.membership.id));

    const [persistedTask, follower, directMembership] = await Promise.all([
      db.query.taskTable.findFirst({ where: eq(schema.taskTable.id, task.id) }),
      db.query.taskFollowerTable.findFirst({
        where: and(
          eq(schema.taskFollowerTable.taskId, task.id),
          eq(schema.taskFollowerTable.userId, owner.user.id),
        ),
      }),
      db.query.projectMemberTable.findFirst({
        where: and(
          eq(schema.projectMemberTable.projectId, project.id),
          eq(schema.projectMemberTable.userId, owner.user.id),
        ),
      }),
    ]);
    expect(directMembership).toBeUndefined();
    expect(persistedTask?.userId).toBeNull();
    expect(follower).toBeUndefined();
  });

  it("enforces the PM invariant for direct database writes", async () => {
    const creator = await createWorkspaceMember();

    await expect(
      db.insert(schema.projectTable).values({
        workspaceId: creator.workspace.id,
        name: "Orphan project",
        icon: "Folder",
        slug: `orphan-${randomUUID()}`,
      }),
    ).rejects.toThrow();

    mockAuthenticatedSession(creator.user);
    const { app } = createApp();
    const project = await createProject(app, creator.workspace.id);
    await expect(
      db
        .update(schema.projectMemberTable)
        .set({ role: "member" })
        .where(
          and(
            eq(schema.projectMemberTable.projectId, project.id),
            eq(schema.projectMemberTable.userId, creator.user.id),
          ),
        ),
    ).rejects.toThrow();

    const membership = await db.query.projectMemberTable.findFirst({
      where: and(
        eq(schema.projectMemberTable.projectId, project.id),
        eq(schema.projectMemberTable.userId, creator.user.id),
      ),
    });
    expect(membership?.role).toBe("pm");
  });

  it("maps every project membership trigger failure to a stable domain code", async () => {
    const creator = await createWorkspaceMember({ role: "member" });
    const otherWorkspaceUser = await createWorkspaceMember();
    mockAuthenticatedSession(creator.user);
    const { app } = createApp();
    const firstProject = await createProject(app, creator.workspace.id);
    const secondProject = await createProject(app, creator.workspace.id);

    await expectDatabaseDomainError(
      db.insert(schema.projectMemberTable).values({
        projectId: `missing-${randomUUID()}`,
        userId: creator.user.id,
        role: "member",
      }),
      "PROJECT_NOT_FOUND",
    );

    await expectDatabaseDomainError(
      db.insert(schema.projectMemberTable).values({
        projectId: firstProject.id,
        userId: otherWorkspaceUser.user.id,
        role: "member",
      }),
      "PROJECT_MEMBER_WORKSPACE_MISMATCH",
    );

    await expectDatabaseDomainError(
      db.insert(schema.projectTable).values({
        workspaceId: creator.workspace.id,
        name: "Project without PM",
        icon: "Folder",
        slug: `without-pm-${randomUUID()}`,
      }),
      "PROJECT_PM_REQUIRED",
    );

    await expectDatabaseDomainError(
      db
        .update(schema.projectMemberTable)
        .set({ role: "member" })
        .where(
          and(
            eq(schema.projectMemberTable.projectId, firstProject.id),
            eq(schema.projectMemberTable.userId, creator.user.id),
          ),
        ),
      "PROJECT_LAST_PM",
    );

    await expectDatabaseDomainError(
      db
        .update(schema.projectMemberTable)
        .set({ projectId: secondProject.id })
        .where(
          and(
            eq(schema.projectMemberTable.projectId, firstProject.id),
            eq(schema.projectMemberTable.userId, creator.user.id),
          ),
        ),
      "PROJECT_MEMBERSHIP_IMMUTABLE",
    );

    await expectDatabaseDomainError(
      db
        .delete(schema.workspaceUserTable)
        .where(eq(schema.workspaceUserTable.id, creator.membership.id)),
      "WORKSPACE_PM_REPLACEMENT_REQUIRED",
    );
  });

  it("maps an offboarding trigger failure through Better Auth to the API", async () => {
    const projectPm = await createWorkspaceMember({ role: "member" });
    const admin = await addWorkspaceUser(projectPm.workspace.id, "admin");
    const sessionSpy = mockAuthenticatedSession(projectPm.user);
    const { app } = createApp();
    await createProject(app, projectPm.workspace.id);
    sessionSpy.mockRestore();

    const sessionToken = `session-token-${randomUUID()}`;
    await db.insert(schema.sessionTable).values({
      id: `session-${randomUUID()}`,
      token: sessionToken,
      userId: admin.user.id,
      activeOrganizationId: projectPm.workspace.id,
      expiresAt: new Date(Date.now() + 60_000),
      updatedAt: new Date(),
    });

    const response = await app.request("/api/auth/organization/remove-member", {
      method: "POST",
      headers: {
        authorization: `Bearer ${sessionToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        organizationId: projectPm.workspace.id,
        memberIdOrEmail: projectPm.membership.id,
      }),
    });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      code: "WORKSPACE_PM_REPLACEMENT_REQUIRED",
      message: "Assign a workspace owner before removing this project PM",
    });

    const membership = await db.query.workspaceUserTable.findFirst({
      where: eq(schema.workspaceUserTable.id, projectPm.membership.id),
    });
    expect(membership).toBeDefined();
  });

  it("serializes concurrent direct removals so one PM always remains", async () => {
    const creator = await createWorkspaceMember();
    const secondPm = await addWorkspaceUser(creator.workspace.id);
    mockAuthenticatedSession(creator.user);
    const { app } = createApp();
    const project = await createProject(app, creator.workspace.id);

    await app.request(`/api/project/${project.id}/members`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userIds: [secondPm.user.id] }),
    });
    const promoteResponse = await app.request(
      `/api/project/${project.id}/members/${secondPm.user.id}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: "pm" }),
      },
    );
    expect(promoteResponse.status).toBe(200);

    const removals = await Promise.allSettled([
      db
        .delete(schema.projectMemberTable)
        .where(
          and(
            eq(schema.projectMemberTable.projectId, project.id),
            eq(schema.projectMemberTable.userId, creator.user.id),
          ),
        ),
      db
        .delete(schema.projectMemberTable)
        .where(
          and(
            eq(schema.projectMemberTable.projectId, project.id),
            eq(schema.projectMemberTable.userId, secondPm.user.id),
          ),
        ),
    ]);

    expect(removals.map((result) => result.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    const remainingPms = await db
      .select({ userId: schema.projectMemberTable.userId })
      .from(schema.projectMemberTable)
      .where(
        and(
          eq(schema.projectMemberTable.projectId, project.id),
          eq(schema.projectMemberTable.role, "pm"),
        ),
      );
    expect(remainingPms).toHaveLength(1);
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
