export type Team = {
  id: string;
  name: string;
  workspaceId: string;
  memberCount: number;
  leader: { userId: string; name: string } | null;
};

export type TeamMember = {
  id: string;
  userId: string;
  teamId: string;
  role: string | null;
  user: { name: string; email: string; image: string | null };
};
