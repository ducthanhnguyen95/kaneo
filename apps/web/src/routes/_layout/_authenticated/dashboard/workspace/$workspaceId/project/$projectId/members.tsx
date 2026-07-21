import { createFileRoute } from "@tanstack/react-router";
import { UserPlus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import ProjectLayout from "@/components/common/project-layout";
import PageTitle from "@/components/page-title";
import AddProjectMembersDialog from "@/components/project-members/add-project-members-dialog";
import ProjectMembersView from "@/components/project-members/project-members-view";
import { Button } from "@/components/ui/button";
import useGetProject from "@/hooks/queries/project/use-get-project";
import useGetProjectMembers from "@/hooks/queries/project-member/use-get-project-members";
import type { ProjectMembersResponse } from "@/types/project-member";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/workspace/$workspaceId/project/$projectId/members",
)({
  component: ProjectMembersPage,
});

function ProjectMembersPage() {
  const { t } = useTranslation();
  const { projectId, workspaceId } = Route.useParams();
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const membersQuery = useGetProjectMembers(projectId);
  const { data: project } = useGetProject({ id: projectId, workspaceId });
  const membersData = membersQuery.data as ProjectMembersResponse | undefined;

  return (
    <ProjectLayout
      projectId={projectId}
      workspaceId={workspaceId}
      activeView="members"
      headerActions={
        membersData?.canManage ? (
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => setAddDialogOpen(true)}
          >
            <UserPlus aria-hidden="true" />
            {t("projectMembers:actions.addMembers")}
          </Button>
        ) : undefined
      }
    >
      <PageTitle
        title={t("projectMembers:pageTitle", {
          project: project?.name ?? t("projectMembers:projectFallback"),
        })}
      />
      <ProjectMembersView
        data={membersData}
        isLoading={membersQuery.isLoading}
        isError={membersQuery.isError}
        onRetry={() => void membersQuery.refetch()}
        projectId={projectId}
        projectName={project?.name}
        workspaceId={workspaceId}
      />

      {membersData?.canManage ? (
        <AddProjectMembersDialog
          open={addDialogOpen}
          onOpenChange={setAddDialogOpen}
          projectId={projectId}
          workspaceId={workspaceId}
        />
      ) : null}
    </ProjectLayout>
  );
}
