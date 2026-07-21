import { createFileRoute } from "@tanstack/react-router";
import { UserPlus } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import WorkspaceLayout from "@/components/common/workspace-layout";
import PageTitle from "@/components/page-title";
import InviteTeamMemberModal from "@/components/team/invite-team-member-modal";
import MembersTable from "@/components/team/members-table";
import { Button } from "@/components/ui/button";
import useGetFullWorkspace from "@/hooks/queries/workspace/use-get-full-workspace";
import useGetWorkspaceMemberProjectCounts from "@/hooks/queries/workspace-users/use-get-workspace-member-project-counts";
import { useWorkspacePermission } from "@/hooks/use-workspace-permission";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/workspace/$workspaceId/members",
)({
  component: RouteComponent,
});

function RouteComponent() {
  const { t } = useTranslation();
  const { workspaceId } = Route.useParams();
  const { data: workspace } = useGetFullWorkspace({ workspaceId });
  const projectCountsQuery = useGetWorkspaceMemberProjectCounts(workspaceId);
  const { isAdmin } = useWorkspacePermission();

  const [isInviteTeamMemberModalOpen, setIsInviteTeamMemberModalOpen] =
    useState(false);

  const users = workspace?.members;
  const userInvitations = workspace?.invitations;
  const projectCountByUserId = useMemo(
    () =>
      Object.fromEntries(
        (
          (projectCountsQuery.data ?? []) as Array<{
            id: string;
            userId?: string;
            projectCount: number;
          }>
        ).map((member) => [member.userId ?? member.id, member.projectCount]),
      ),
    [projectCountsQuery.data],
  );

  return (
    <>
      <PageTitle title={t("team:members.pageTitle")} />
      <WorkspaceLayout
        title={t("team:members.pageTitle")}
        headerActions={
          isAdmin ? (
            <Button
              onClick={() => setIsInviteTeamMemberModalOpen(true)}
              variant="outline"
              size="xs"
              className="gap-1 w-full md:w-auto"
            >
              <UserPlus className="w-3 h-3" />
              {t("team:members.inviteMember")}
            </Button>
          ) : undefined
        }
      >
        <MembersTable
          users={users ?? []}
          invitations={userInvitations ?? []}
          projectCountByUserId={projectCountByUserId}
          isProjectCountLoading={projectCountsQuery.isLoading}
          isProjectCountError={projectCountsQuery.isError}
        />

        <InviteTeamMemberModal
          open={isInviteTeamMemberModalOpen}
          onClose={() => setIsInviteTeamMemberModalOpen(false)}
        />
      </WorkspaceLayout>
    </>
  );
}
