import type { AvailableProjectMember } from "@/types/project-member";

export function filterAvailableProjectMembers(
  members: AvailableProjectMember[],
  query: string,
) {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) return members;

  return members.filter((member) =>
    `${member.name} ${member.email}`
      .toLocaleLowerCase()
      .includes(normalizedQuery),
  );
}
