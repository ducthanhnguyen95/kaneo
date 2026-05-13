import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import WorkspaceLayout from "@/components/common/workspace-layout";
import PageTitle from "@/components/page-title";
import TeamsTable from "@/components/team/teams-table";
import useGetFullWorkspace from "@/hooks/queries/workspace/use-get-full-workspace";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/workspace/$workspaceId/teams",
)({
  component: RouteComponent,
});

function RouteComponent() {
  const { t } = useTranslation();
  const { workspaceId } = Route.useParams();
  const { data: workspace } = useGetFullWorkspace({ workspaceId });

  const workspaceUsers = workspace?.members ?? [];

  return (
    <>
      <PageTitle title={t("team:teams.pageTitle")} />
      <WorkspaceLayout title={t("team:teams.pageTitle")}>
        <TeamsTable workspaceUsers={workspaceUsers} />
      </WorkspaceLayout>
    </>
  );
}
