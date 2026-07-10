import { createFileRoute } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import WorkspaceLayout from "@/components/common/workspace-layout";
import PageTitle from "@/components/page-title";
import CreateTeamModal from "@/components/team/create-team-modal";
import TeamsTable from "@/components/team/teams-table";
import { Button } from "@/components/ui/button";
import useGetFullWorkspace from "@/hooks/queries/workspace/use-get-full-workspace";
import { useWorkspacePermission } from "@/hooks/use-workspace-permission";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/workspace/$workspaceId/teams",
)({
  component: RouteComponent,
});

function RouteComponent() {
  const { t } = useTranslation();
  const { workspaceId } = Route.useParams();
  const { data: workspace } = useGetFullWorkspace({ workspaceId });
  const { isOwner } = useWorkspacePermission();
  const [isCreateTeamModalOpen, setIsCreateTeamModalOpen] = useState(false);

  const workspaceUsers = workspace?.members ?? [];

  return (
    <>
      <PageTitle title={t("team:teams.pageTitle")} />
      <WorkspaceLayout
        title={t("team:teams.pageTitle")}
        headerActions={
          isOwner ? (
            <Button
              onClick={() => setIsCreateTeamModalOpen(true)}
              variant="outline"
              size="xs"
              className="gap-1 w-full md:w-auto"
            >
              <Plus className="w-3 h-3" />
              {t("team:teams.createTeam")}
            </Button>
          ) : undefined
        }
      >
        <TeamsTable
          workspaceUsers={workspaceUsers}
          canCreateTeam={isOwner}
          onCreateTeam={() => setIsCreateTeamModalOpen(true)}
        />
      </WorkspaceLayout>

      <CreateTeamModal
        open={isCreateTeamModalOpen}
        onClose={() => setIsCreateTeamModalOpen(false)}
        workspaceId={workspaceId}
      />
    </>
  );
}
