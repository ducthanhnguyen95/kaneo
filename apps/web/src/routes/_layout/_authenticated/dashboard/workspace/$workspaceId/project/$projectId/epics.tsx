import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";
import ProjectLayout from "@/components/common/project-layout";
import EpicsView from "@/components/epics/epics-view";
import PageTitle from "@/components/page-title";
import TaskDetailsSheet from "@/components/task/task-details-sheet";
import queryClient from "@/query-client";

type EpicsSearchParams = {
  taskId?: string;
};

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/workspace/$workspaceId/project/$projectId/epics",
)({
  component: EpicsPage,
  validateSearch: (search: Record<string, unknown>): EpicsSearchParams => ({
    taskId: typeof search.taskId === "string" ? search.taskId : undefined,
  }),
});

function EpicsPage() {
  const { workspaceId, projectId } = Route.useParams();
  const { taskId } = Route.useSearch();
  const navigate = useNavigate();

  const handleCloseSheet = useCallback(() => {
    navigate({ to: ".", search: {}, replace: true });
  }, [navigate]);

  const handleDeleted = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["epics", projectId] });
  }, [projectId]);

  return (
    <ProjectLayout
      projectId={projectId}
      workspaceId={workspaceId}
      activeView="epics"
    >
      <PageTitle title="Epics" />
      <EpicsView
        projectId={projectId}
        workspaceId={workspaceId}
        selectedTaskId={taskId}
      />
      <TaskDetailsSheet
        taskId={taskId}
        projectId={projectId}
        workspaceId={workspaceId}
        onClose={handleCloseSheet}
        onDeleted={handleDeleted}
      />
    </ProjectLayout>
  );
}
