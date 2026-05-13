import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Circle } from "lucide-react";
import { useState } from "react";
import WorkspaceLayout from "@/components/common/workspace-layout";
import PageTitle from "@/components/page-title";
import { Button } from "@/components/ui/button";
import useGetMyTasks from "@/hooks/queries/task/use-get-my-tasks";
import { getColumnIcon } from "@/lib/column";
import { getPriorityIcon } from "@/lib/priority";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/workspace/$workspaceId/my-tasks",
)({
  component: RouteComponent,
});

function RouteComponent() {
  const { workspaceId } = Route.useParams();
  const navigate = useNavigate();
  const [includeCompleted, setIncludeCompleted] = useState(false);

  const { data: tasks = [], isLoading } = useGetMyTasks({
    workspaceId,
    includeCompleted,
  });

  function handleTaskClick(task: { id: string; projectId: string }) {
    navigate({
      to: "/dashboard/workspace/$workspaceId/project/$projectId/task/$taskId",
      params: { workspaceId, projectId: task.projectId, taskId: task.id },
    });
  }

  return (
    <>
      <PageTitle title="My Tasks" />
      <WorkspaceLayout
        title="My Tasks"
        headerActions={
          <Button
            size="xs"
            variant="outline"
            onClick={() => setIncludeCompleted((v) => !v)}
          >
            {includeCompleted ? (
              <CheckCircle2 className="w-3 h-3" />
            ) : (
              <Circle className="w-3 h-3" />
            )}
            {includeCompleted ? "Hide completed" : "Show completed"}
          </Button>
        }
      >
        {isLoading ? (
          <div className="flex items-center justify-center py-16 text-muted-foreground text-sm">
            Loading...
          </div>
        ) : tasks.length === 0 ? (
          <div className="flex items-center justify-center py-16 text-muted-foreground text-sm">
            No tasks assigned to you
          </div>
        ) : (
          <div className="px-6 pt-5 pb-8 max-w-3xl">
            <div className="flex flex-col divide-y divide-border rounded-lg border bg-background overflow-hidden">
              {tasks.map(
                (task: {
                  id: string;
                  title: string;
                  number: number | null;
                  status: string;
                  priority: string | null;
                  dueDate: string | null;
                  projectId: string;
                  projectName: string;
                  projectSlug: string;
                }) => (
                  <button
                    key={task.id}
                    type="button"
                    className="flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/40 transition-colors"
                    onClick={() => handleTaskClick(task)}
                  >
                    <span className="shrink-0">
                      {getColumnIcon(task.status)}
                    </span>
                    <span className="shrink-0">
                      {getPriorityIcon(task.priority ?? "no-priority")}
                    </span>
                    <span className="text-xs text-muted-foreground shrink-0 font-medium w-16">
                      {task.projectSlug}-{task.number}
                    </span>
                    <span className="flex-1 text-sm font-medium truncate">
                      {task.title}
                    </span>
                    <span className="text-xs text-muted-foreground shrink-0">
                      {task.projectName}
                    </span>
                    {task.dueDate && (
                      <span className="text-xs text-muted-foreground shrink-0">
                        {new Date(task.dueDate).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                        })}
                      </span>
                    )}
                  </button>
                ),
              )}
            </div>
          </div>
        )}
      </WorkspaceLayout>
    </>
  );
}
