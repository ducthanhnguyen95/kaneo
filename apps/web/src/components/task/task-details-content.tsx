import { useNavigate } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import Activity from "@/components/activity";
import CommentInput from "@/components/activity/comment-input";
import { isCommentActivity } from "@/components/activity/utils";
import { ExternalLinksAccordion } from "@/components/external-links/external-links-accordion";
import useAuth from "@/components/providers/auth-provider/hooks/use-auth";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { Timeline } from "@/components/ui/timeline";
import useGetActivitiesByTaskId from "@/hooks/queries/activity/use-get-activities-by-task-id";
import useExternalLinks from "@/hooks/queries/external-link/use-external-links";
import useGetProject from "@/hooks/queries/project/use-get-project";
import useGetTask from "@/hooks/queries/task/use-get-task";
import type { ExternalLink } from "@/types/external-link";
import type { TaskAncestor } from "@/types/task";
import TaskDescription from "./task-description";
import TaskRelations from "./task-relations";
import TaskSubtasks from "./task-subtasks";
import TaskTimeTracking from "./task-time-tracking";
import TaskTitle from "./task-title";
import TaskTypeBadge from "./task-type-badge";

type TaskDetailsContentProps = {
  taskId: string | undefined;
  projectId: string;
  workspaceId: string;
  className?: string;
};

export default function TaskDetailsContent({
  taskId,
  projectId,
  workspaceId,
  className,
}: TaskDetailsContentProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: task } = useGetTask(taskId ?? "");
  const { data: project } = useGetProject({ id: projectId, workspaceId });
  const { data: activities = [] } = useGetActivitiesByTaskId(taskId ?? "");
  const { data: externalLinks = [], isLoading: isLoadingExternalLinks } =
    useExternalLinks(taskId ?? "");
  const { user } = useAuth();

  const ancestorPath: TaskAncestor[] =
    (task as { ancestorPath?: TaskAncestor[] })?.ancestorPath ?? [];

  const [activityTab, setActivityTab] = useState<
    "comments" | "history" | "all"
  >("comments");

  // Activities arrive newest-first. Keep comments separated from system
  // history so the two streams are no longer interleaved (GLE-1643).
  const comments = useMemo(
    () => activities.filter((activity) => isCommentActivity(activity)),
    [activities],
  );
  const history = useMemo(
    () => activities.filter((activity) => !isCommentActivity(activity)),
    [activities],
  );
  // Comments read like a chat: oldest first, newest near the input below.
  const commentsChronological = useMemo(
    () => [...comments].reverse(),
    [comments],
  );

  const renderTimeline = (items: typeof activities) => (
    <Timeline>
      {items.map((activity, index) => {
        const nextActivity = items[index + 1];
        const showConnector =
          !isCommentActivity(activity) &&
          Boolean(nextActivity) &&
          !isCommentActivity(nextActivity);

        return (
          <Activity
            key={activity.id}
            activity={activity}
            step={items.length - index}
            showConnector={showConnector}
          />
        );
      })}
    </Timeline>
  );

  if (!taskId) return null;

  const canComment = Boolean(user?.id && taskId);

  return (
    <div className={`${className} gap-4`}>
      <div className="flex flex-col gap-2.5">
        {ancestorPath.length > 0 && (
          <nav className="flex items-center flex-wrap gap-0.5 text-xs text-muted-foreground">
            {ancestorPath.map((ancestor, i) => (
              <span key={ancestor.id} className="flex items-center gap-0.5">
                {i > 0 && (
                  <ChevronRight className="size-3 text-muted-foreground/50 shrink-0" />
                )}
                <button
                  type="button"
                  className="flex items-center gap-1 hover:text-foreground transition-colors"
                  onClick={() =>
                    navigate({
                      to: "/dashboard/workspace/$workspaceId/project/$projectId/task/$taskId",
                      params: { workspaceId, projectId, taskId: ancestor.id },
                    })
                  }
                >
                  <TaskTypeBadge type={ancestor.type} />
                  <span className="font-medium truncate max-w-[120px]">
                    {ancestor.title}
                  </span>
                </button>
              </span>
            ))}
            <ChevronRight className="size-3 text-muted-foreground/50 shrink-0" />
            <span className="font-medium text-foreground/70">
              {t("tasks:detail.current")}
            </span>
          </nav>
        )}
        <div className="flex items-center gap-2">
          {task?.type && <TaskTypeBadge type={task.type} showLabel />}
          <p className="text-xs font-semibold text-foreground/70">
            {project?.slug}-{task?.number}
          </p>
        </div>
        <TaskTitle taskId={taskId} />
        <TaskDescription taskId={taskId} />
      </div>
      {!isLoadingExternalLinks && externalLinks.length > 0 && (
        <div className="mt-4">
          <ExternalLinksAccordion
            externalLinks={externalLinks as ExternalLink[]}
            isLoading={isLoadingExternalLinks}
          />
        </div>
      )}
      <div className="mt-4">
        <TaskSubtasks
          taskId={taskId}
          projectId={projectId}
          workspaceId={workspaceId}
          taskType={task?.type ?? "task"}
        />
      </div>
      <div className="mt-2">
        <TaskRelations
          taskId={taskId}
          projectId={projectId}
          workspaceId={workspaceId}
        />
      </div>
      {(task?.type === "task" ||
        task?.type === "subtask" ||
        task?.type === "bug" ||
        task?.type === "change_request" ||
        task?.type === "uat_bug") && (
        <div className="mt-2">
          <TaskTimeTracking taskId={taskId} />
        </div>
      )}
      <span className="text-sm font-medium text-muted-foreground h-[1px] bg-border w-full block shrink-0" />
      <div className="flex flex-col gap-4">
        <h1 className="text-md font-semibold">{t("tasks:detail.activity")}</h1>
        <Tabs
          value={activityTab}
          onValueChange={(value) =>
            setActivityTab(value as "comments" | "history" | "all")
          }
        >
          <TabsList>
            <TabsTab value="comments">
              {t("tasks:detail.tabs.comments")}
            </TabsTab>
            <TabsTab value="history">{t("tasks:detail.tabs.history")}</TabsTab>
            <TabsTab value="all">{t("tasks:detail.tabs.all")}</TabsTab>
          </TabsList>

          <TabsPanel value="comments" className="flex flex-col gap-4">
            {comments.length > 0 ? (
              renderTimeline(commentsChronological)
            ) : (
              <p className="text-sm font-medium text-muted-foreground">
                {t("tasks:detail.noComments")}
              </p>
            )}
            {canComment && <CommentInput taskId={taskId} />}
          </TabsPanel>

          <TabsPanel value="history" className="flex flex-col gap-4">
            {history.length > 0 ? (
              renderTimeline(history)
            ) : (
              <p className="text-sm font-medium text-muted-foreground">
                {t("tasks:detail.noActivity")}
              </p>
            )}
          </TabsPanel>

          <TabsPanel value="all" className="flex flex-col gap-4">
            {canComment && <CommentInput taskId={taskId} />}
            {activities.length > 0 ? (
              renderTimeline(activities)
            ) : (
              <p className="text-sm font-medium text-muted-foreground">
                {t("tasks:detail.noActivity")}
              </p>
            )}
          </TabsPanel>
        </Tabs>
      </div>
    </div>
  );
}
