import {
  createFileRoute,
  Outlet,
  useLocation,
  useNavigate,
  useParams,
} from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import PageTitle from "@/components/page-title";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import useGetProject from "@/hooks/queries/project/use-get-project";
import useGetProjects from "@/hooks/queries/project/use-get-projects";
import useActiveWorkspace from "@/hooks/queries/workspace/use-active-workspace";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/settings",
)({
  component: SettingsLayout,
});

function SettingsLayout() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { data: workspace } = useActiveWorkspace();
  const { projectId } = useParams({
    strict: false,
    select: (params) => ({
      projectId:
        "projectId" in params && typeof params.projectId === "string"
          ? params.projectId
          : undefined,
    }),
  });
  // When the settings route has no workspaceId in the URL, the active workspace
  // may not be resolved yet (session still loading). Fall back to the workspace
  // that owns the project currently being viewed so "Back to Workspace" always
  // has a valid target.
  const { data: project } = useGetProject({
    id: projectId ?? "",
    workspaceId: workspace?.id ?? "",
  });
  const resolvedWorkspaceId = workspace?.id ?? project?.workspaceId;
  const { data: projects } = useGetProjects({
    workspaceId: workspace?.id ?? "",
  });
  const manageableProjects = projects?.filter((project) => project.canManage);

  const handleBackToWorkspace = () => {
    if (resolvedWorkspaceId) {
      navigate({
        to: "/dashboard/workspace/$workspaceId",
        params: { workspaceId: resolvedWorkspaceId },
      });
      return;
    }
    // No workspace resolved yet: let the dashboard route figure out the active
    // workspace and redirect, instead of navigating to an empty workspaceId
    // (which does not match any route and renders Not Found).
    navigate({ to: "/dashboard" });
  };

  const getActiveTab = () => {
    const pathname = location.pathname;
    if (pathname.includes("/dashboard/settings/account")) {
      return "account";
    }
    if (pathname.includes("/dashboard/settings/workspace")) {
      return "workspace";
    }
    if (pathname.includes("/dashboard/settings/projects")) {
      return "project";
    }
    return "account";
  };

  const activeTab = getActiveTab();

  return (
    <>
      <PageTitle title={t("navigation:page.settingsTitle")} />
      <div className="flex flex-col gap-4 p-4 bg-sidebar w-full h-full">
        <div className="flex flex-col gap-4 bg-card h-full border border-border rounded-md p-4 relative overflow-hidden">
          <div>
            <Button variant="ghost" size="sm" onClick={handleBackToWorkspace}>
              <ChevronLeft className=" border border-border rounded-md p-1 size-6" />
              {t("navigation:page.backToWorkspace")}
            </Button>

            <h1 className="text-2xl font-semibold pl-2 mt-2">
              {t("navigation:page.settingsTitle")}
            </h1>

            <Tabs value={activeTab} className="w-[400px] pt-2">
              <TabsList className="bg-sidebar gap-2">
                <TabsTrigger
                  className="[&[data-state=active]]:border [&[data-state=active]]:border-border [&[data-state=active]]:rounded-md [&[data-state=active]]:bg-card"
                  value="account"
                  onClick={() =>
                    navigate({ to: "/dashboard/settings/account/information" })
                  }
                >
                  {t("settings:account")}
                </TabsTrigger>
                <TabsTrigger
                  value="workspace"
                  className="[&[data-state=active]]:border [&[data-state=active]]:border-border [&[data-state=active]]:rounded-md [&[data-state=active]]:bg-card"
                  onClick={() =>
                    navigate({ to: "/dashboard/settings/workspace/general" })
                  }
                >
                  {t("navigation:page.settingsWorkspaceTab")}
                </TabsTrigger>
                <TabsTrigger
                  disabled={manageableProjects?.length === 0}
                  value="project"
                  className="[&[data-state=active]]:border [&[data-state=active]]:border-border [&[data-state=active]]:rounded-md [&[data-state=active]]:bg-card"
                  onClick={() =>
                    navigate({ to: "/dashboard/settings/projects" })
                  }
                >
                  {t("navigation:sidebar.projects")}
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          <div className="flex-1 overflow-y-auto">
            <Outlet />
          </div>
        </div>
      </div>
    </>
  );
}
