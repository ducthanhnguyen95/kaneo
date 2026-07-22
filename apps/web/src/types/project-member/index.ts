export type ProjectRole = "pm" | "member";

export type ProjectMemberTeam = {
  id: string;
  name: string;
};

export type ProjectMember = {
  id: string;
  projectId: string;
  userId: string;
  role: ProjectRole;
  joinedAt: string;
  name: string;
  email: string;
  image: string | null;
  teams: ProjectMemberTeam[];
};

export type AvailableProjectMember = Pick<
  ProjectMember,
  "userId" | "name" | "email" | "image" | "teams"
>;

export type ProjectMembersResponse = {
  members: ProjectMember[];
  currentUserRole: ProjectRole | null;
  canManage: boolean;
  pmCount: number;
};
