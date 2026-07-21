import { describe, expect, it } from "vitest";
import type { AvailableProjectMember } from "@/types/project-member";
import { filterAvailableProjectMembers } from "./project-members";

const members: AvailableProjectMember[] = [
  {
    userId: "ada",
    name: "Ada Lovelace",
    email: "ada@example.com",
    image: null,
    teams: [],
  },
  {
    userId: "grace",
    name: "Grace Hopper",
    email: "compiler@example.com",
    image: null,
    teams: [],
  },
];

describe("filterAvailableProjectMembers", () => {
  it("matches names without case sensitivity", () => {
    expect(filterAvailableProjectMembers(members, "  LOVELACE ")).toEqual([
      members[0],
    ]);
  });

  it("matches email addresses", () => {
    expect(filterAvailableProjectMembers(members, "compiler@")).toEqual([
      members[1],
    ]);
  });

  it("returns every member for a blank query", () => {
    expect(filterAvailableProjectMembers(members, "   ")).toBe(members);
  });
});
