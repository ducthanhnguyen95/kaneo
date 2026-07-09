import { Hono } from "hono";
import { describeRoute, validator } from "hono-openapi";
import * as v from "valibot";
import { workspaceAccess } from "../utils/workspace-access-middleware";
import addTeamMemberCtrl from "./controllers/add-team-member";
import createTeamCtrl from "./controllers/create-team";
import deleteTeamCtrl from "./controllers/delete-team";
import getTeamMembersCtrl from "./controllers/get-team-members";
import listTeamsCtrl from "./controllers/list-teams";
import removeTeamMemberCtrl from "./controllers/remove-team-member";
import setTeamMemberRoleCtrl from "./controllers/set-team-member-role";

const team = new Hono<{
  Variables: {
    userId: string;
    workspaceId: string;
  };
}>()
  .get(
    "/",
    describeRoute({
      operationId: "listTeams",
      tags: ["Teams"],
      description: "Get all teams in a workspace",
      responses: {
        200: { description: "List of teams" },
      },
    }),
    validator("query", v.object({ workspaceId: v.string() })),
    workspaceAccess.fromQuery(),
    async (c) => {
      const workspaceId = c.get("workspaceId");
      const teams = await listTeamsCtrl(workspaceId);
      return c.json(teams);
    },
  )
  .post(
    "/",
    describeRoute({
      operationId: "createTeam",
      tags: ["Teams"],
      description: "Create a new team in a workspace",
      responses: {
        200: { description: "Team created" },
        403: { description: "Only workspace owners can create teams" },
      },
    }),
    validator("query", v.object({ workspaceId: v.string() })),
    validator(
      "json",
      v.object({
        name: v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
      }),
    ),
    workspaceAccess.fromQuery(),
    async (c) => {
      const workspaceId = c.get("workspaceId");
      const userId = c.get("userId");
      const { name } = c.req.valid("json");
      const team = await createTeamCtrl(workspaceId, name, userId);
      return c.json(team);
    },
  )
  .get(
    "/:teamId/members",
    describeRoute({
      operationId: "getTeamMembers",
      tags: ["Teams"],
      description: "Get members of a team",
      responses: {
        200: { description: "List of team members" },
      },
    }),
    validator("param", v.object({ teamId: v.string() })),
    validator("query", v.object({ workspaceId: v.string() })),
    workspaceAccess.fromQuery(),
    async (c) => {
      const { teamId } = c.req.valid("param");
      const members = await getTeamMembersCtrl(teamId);
      return c.json(members);
    },
  )
  .post(
    "/:teamId/members",
    describeRoute({
      operationId: "addTeamMember",
      tags: ["Teams"],
      description: "Add a member to a team",
      responses: {
        200: { description: "Team member added" },
      },
    }),
    validator("param", v.object({ teamId: v.string() })),
    validator("query", v.object({ workspaceId: v.string() })),
    validator("json", v.object({ userId: v.string() })),
    workspaceAccess.fromQuery(),
    async (c) => {
      const { teamId } = c.req.valid("param");
      const { userId } = c.req.valid("json");
      const member = await addTeamMemberCtrl(teamId, userId);
      return c.json(member);
    },
  )
  .delete(
    "/:teamId/members/:userId",
    describeRoute({
      operationId: "removeTeamMember",
      tags: ["Teams"],
      description: "Remove a member from a team",
      responses: {
        200: { description: "Team member removed" },
      },
    }),
    validator("param", v.object({ teamId: v.string(), userId: v.string() })),
    validator("query", v.object({ workspaceId: v.string() })),
    workspaceAccess.fromQuery(),
    async (c) => {
      const { teamId, userId } = c.req.valid("param");
      await removeTeamMemberCtrl(teamId, userId);
      return c.json({ success: true });
    },
  )
  .put(
    "/:teamId/members/:userId/role",
    describeRoute({
      operationId: "setTeamMemberRole",
      tags: ["Teams"],
      description: "Set or unset team leader role for a team member",
      responses: {
        200: { description: "Role updated" },
      },
    }),
    validator("param", v.object({ teamId: v.string(), userId: v.string() })),
    validator("query", v.object({ workspaceId: v.string() })),
    validator("json", v.object({ role: v.nullable(v.literal("teamleader")) })),
    workspaceAccess.fromQuery(),
    async (c) => {
      const { teamId, userId } = c.req.valid("param");
      const { role } = c.req.valid("json");
      await setTeamMemberRoleCtrl(teamId, userId, role);
      return c.json({ success: true });
    },
  )
  .delete(
    "/:teamId",
    describeRoute({
      operationId: "deleteTeam",
      tags: ["Teams"],
      description: "Delete a team",
      responses: {
        200: { description: "Team deleted" },
      },
    }),
    validator("param", v.object({ teamId: v.string() })),
    validator("query", v.object({ workspaceId: v.string() })),
    workspaceAccess.fromQuery(),
    async (c) => {
      const { teamId } = c.req.valid("param");
      const workspaceId = c.get("workspaceId");
      await deleteTeamCtrl(teamId, workspaceId);
      return c.json({ success: true });
    },
  );

export default team;
