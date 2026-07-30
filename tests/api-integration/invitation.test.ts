import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import db, { schema } from "../../apps/api/src/database";
import { waitForEventHandlers } from "../../apps/api/src/events";
import { createApp } from "../../apps/api/src/index";

const origin = "http://localhost:5173";

function mergeCookieJar(cookieJar: string, res: Response): string {
  const incoming = res.headers.getSetCookie?.() ?? [];
  if (incoming.length === 0) {
    return cookieJar;
  }
  const pairs = incoming.map((c) => c.split(";")[0]).filter(Boolean);
  const prefix = cookieJar ? `${cookieJar}; ` : "";
  return `${prefix}${pairs.join("; ")}`;
}

describe("API integration: workspace invitation audit log", () => {
  beforeEach(async () => {
    // Truncate tables
    await db.execute(
      sql.raw(`
        TRUNCATE TABLE
          "invitation",
          "workspace",
          "workspace_member",
          "user",
          "audit_log"
        RESTART IDENTITY CASCADE
      `),
    );
  });

  it("creates an audit log when inviting a workspace member", async () => {
    const { app } = createApp();

    // 1. Sign up and sign in a creator
    const email = `creator-${randomUUID()}@example.com`;
    const password = "Password123!";
    let jar = "csrf=1";

    const signUpRes = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Origin: origin,
        Cookie: jar,
      },
      body: JSON.stringify({
        name: "Workspace Owner",
        email,
        password,
      }),
    });
    expect(signUpRes.status).toBe(200);
    jar = mergeCookieJar(jar, signUpRes);

    // 2. Create organization (workspace)
    const workspaceName = "Integration Workspace";
    const createOrgRes = await app.request("/api/auth/organization/create", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Origin: origin,
        Cookie: jar,
      },
      body: JSON.stringify({
        name: workspaceName,
        slug: `workspace-${randomUUID()}`,
      }),
    });
    expect(createOrgRes.status).toBe(200);
    const org = await createOrgRes.json();
    jar = mergeCookieJar(jar, createOrgRes);

    // 3. Invite member
    const inviteRes = await app.request(
      "/api/auth/organization/invite-member",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Origin: origin,
          Cookie: jar,
        },
        body: JSON.stringify({
          email: "invited-user@example.com",
          role: "member",
          organizationId: org.id,
        }),
      },
    );

    console.log("invite-member status:", inviteRes.status);
    const inviteBody = await inviteRes.text();
    console.log("invite-member response:", inviteBody);
    expect(inviteRes.status).toBe(200);

    // 4. Wait for event handlers and assert audit log
    await waitForEventHandlers();
    const auditLogs = await db.select().from(schema.auditLogTable);
    console.log("All Audit Logs in DB:", JSON.stringify(auditLogs, null, 2));

    const inviteLog = auditLogs.find(
      (log) => log.action === "workspace.member_invited",
    );
    expect(inviteLog).toBeDefined();
    expect(inviteLog?.workspaceId).toBe(org.id);
    expect(inviteLog?.workspaceName).toBe(workspaceName);
    expect(inviteLog?.entityId).toBeDefined();
    expect(inviteLog?.entityName).toBe("invited-user@example.com");
    expect(inviteLog?.changes).toEqual([
      {
        field: "email",
        oldValue: null,
        newValue: "invited-user@example.com",
      },
      {
        field: "role",
        oldValue: null,
        newValue: "member",
      },
    ]);

    const orgJson = org;
    const invitation = JSON.parse(inviteBody);

    // 4. Sign up and sign in the invited user
    const inviteeEmail = "invited-user@example.com";
    const inviteePassword = "Password123!";
    let inviteeJar = "csrf=1";

    const inviteeSignUpRes = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Origin: origin,
        Cookie: inviteeJar,
      },
      body: JSON.stringify({
        name: "Nguyễn Đức Thành",
        email: inviteeEmail,
        password: inviteePassword,
      }),
    });
    expect(inviteeSignUpRes.status).toBe(200);
    inviteeJar = mergeCookieJar(inviteeJar, inviteeSignUpRes);

    // 5. Accept invitation
    const acceptRes = await app.request(
      "/api/auth/organization/accept-invitation",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Origin: origin,
          Cookie: inviteeJar,
        },
        body: JSON.stringify({
          invitationId: invitation.id,
        }),
      },
    );
    console.log("accept-invitation status:", acceptRes.status);
    const acceptBody = await acceptRes.text();
    console.log("accept-invitation response:", acceptBody);
    expect(acceptRes.status).toBe(200);

    // 6. Wait for event handlers and check member_joined audit log
    await waitForEventHandlers();
    const finalAuditLogs = await db.select().from(schema.auditLogTable);
    console.log(
      "All Audit Logs in DB after accept:",
      JSON.stringify(finalAuditLogs, null, 2),
    );

    const joinedLog = finalAuditLogs.find(
      (log) => log.action === "workspace.member_joined",
    );
    expect(joinedLog).toBeDefined();
    expect(joinedLog?.workspaceId).toBe(orgJson.id);
    expect(joinedLog?.workspaceName).toBe(workspaceName);
    expect(joinedLog?.entityName).toBe("Nguyễn Đức Thành");
    expect(joinedLog?.userName).toBe("Nguyễn Đức Thành");
    expect(joinedLog?.changes).toEqual([
      {
        field: "role",
        oldValue: null,
        newValue: "member",
      },
    ]);
  });
});
