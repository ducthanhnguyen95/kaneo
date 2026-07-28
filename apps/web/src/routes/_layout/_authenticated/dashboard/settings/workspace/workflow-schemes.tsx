import { createFileRoute } from "@tanstack/react-router";
import {
  Bookmark,
  Bug,
  CheckSquare,
  Copy,
  FlaskConical,
  GitPullRequest,
  HelpCircle,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { useState } from "react";
import PageTitle from "@/components/page-title";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { WorkflowStatusEditor } from "@/components/workflow/workflow-status-editor";
import { useGetWorkspaceWorkflow } from "@/hooks/queries/workflow-status/use-get-workspace-workflow";
import { useUpdateWorkspaceWorkflow } from "@/hooks/queries/workflow-status/use-update-workspace-workflow";
import { useWorkspacePermission } from "@/hooks/use-workspace-permission";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/settings/workspace/workflow-schemes",
)({
  component: WorkflowSchemesRouteComponent,
});

const ISSUE_TYPES_CONFIG = [
  {
    type: "epic",
    label: "Epic",
    icon: Zap,
    colorClass: "text-pink-600 dark:text-pink-400",
  },
  {
    type: "story",
    label: "Story",
    icon: Bookmark,
    colorClass: "text-green-600 dark:text-green-400",
  },
  {
    type: "task",
    label: "Task",
    icon: CheckSquare,
    colorClass: "text-blue-600 dark:text-blue-400",
  },
  {
    type: "bug",
    label: "Bug",
    icon: Bug,
    colorClass: "text-red-600 dark:text-red-400",
  },
  {
    type: "change_request",
    label: "Change Request",
    icon: GitPullRequest,
    colorClass: "text-amber-600 dark:text-amber-400",
  },
  {
    type: "uat_bug",
    label: "UAT Bug",
    icon: FlaskConical,
    colorClass: "text-orange-600 dark:text-orange-400",
  },
  {
    type: "other",
    label: "Other",
    icon: HelpCircle,
    colorClass: "text-purple-600 dark:text-purple-400",
  },
  {
    type: "subtask",
    label: "Sub-task",
    icon: Copy,
    colorClass: "text-blue-600 dark:text-blue-400",
  },
];

function WorkflowSchemesRouteComponent() {
  const { workspace, isAdmin, isOwner } = useWorkspacePermission();
  const workspaceId = workspace?.id || "";

  const [activeType, setActiveType] = useState<string>("epic");
  const [activeTab, setActiveTab] = useState<"statuses" | "transitions">(
    "statuses",
  );

  const { data: statusesData, isLoading } =
    useGetWorkspaceWorkflow(workspaceId);
  const updateMutation = useUpdateWorkspaceWorkflow();

  if (!workspaceId) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="text-sm text-muted-foreground animate-pulse">
          Loading workspace...
        </div>
      </div>
    );
  }

  if (!isAdmin && !isOwner) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <Card className="max-w-md w-full border-destructive/20 bg-destructive/5">
          <CardContent className="pt-6 text-center space-y-3">
            <ShieldCheck className="h-10 w-10 text-destructive mx-auto" />
            <h2 className="text-base font-semibold">Access Denied</h2>
            <p className="text-xs text-muted-foreground">
              Workspace workflow schemes can only be edited by Workspace
              Administrators or Owners.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const getStatusesForType = (type: string) => {
    if (!statusesData || !Array.isArray(statusesData)) return [];
    return (
      statusesData as Array<{
        id?: string;
        type: string;
        name: string;
        category: "todo" | "in_progress" | "done";
        position: number;
      }>
    )
      .filter((s) => s.type === type)
      .map((s) => ({
        id: s.id,
        name: s.name,
        category: s.category,
        position: s.position,
      }));
  };

  const handleActiveTypeChange = (value: string | undefined) => {
    if (value) {
      setActiveType(value);
      setActiveTab("statuses");
    }
  };

  return (
    <div className="flex flex-col gap-6 py-2 pr-6">
      <div className="space-y-1">
        <PageTitle title="Workflow Schemes" />
        <h1 className="text-2xl font-semibold">Workflow Schemes</h1>
        <p className="text-sm text-muted-foreground">
          Define default status lists for each Issue Type across the workspace.
          New projects will inherit these workflows by default.
        </p>
      </div>

      <Separator />

      {isLoading ? (
        <div className="flex justify-center items-center py-20">
          <div className="flex flex-col items-center gap-3">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
            <p className="text-xs text-muted-foreground">
              Loading workflow schemes...
            </p>
          </div>
        </div>
      ) : (
        <Accordion
          type="single"
          collapsible
          value={activeType}
          onValueChange={handleActiveTypeChange}
          className="w-full space-y-4"
        >
          {ISSUE_TYPES_CONFIG.map((item) => {
            const currentTypeStatuses = getStatusesForType(item.type);
            const Icon = item.icon;

            return (
              <AccordionItem
                key={item.type}
                value={item.type}
                className="rounded-xl border bg-card px-4 py-3 shadow-xs hover:border-muted-foreground/30 transition-all data-panel-open:border-primary/50 data-panel-open:shadow-md mb-4 animate-in fade-in-50 duration-200"
              >
                <AccordionTrigger className="px-0 hover:no-underline items-center py-1">
                  <div className="flex items-center justify-between w-full pr-4">
                    <div className="flex items-center gap-3">
                      <Icon
                        className={`h-5 w-5 transition-colors ${item.colorClass}`}
                      />
                      <span className="text-base font-semibold text-foreground">
                        {item.label}
                      </span>
                      <span
                        className={`text-xs px-2.5 py-0.5 rounded-full border transition-colors font-medium ${
                          activeType === item.type
                            ? "bg-primary/10 text-primary border-primary/20"
                            : "bg-muted text-muted-foreground border-transparent"
                        }`}
                      >
                        {currentTypeStatuses.length}{" "}
                        {currentTypeStatuses.length === 1
                          ? "status"
                          : "statuses"}
                      </span>
                    </div>
                  </div>
                </AccordionTrigger>
                <AccordionContent className="px-0 pt-4 pb-2 border-t mt-2">
                  <div className="flex border-b border-border mb-4">
                    <button
                      type="button"
                      onClick={() => setActiveTab("statuses")}
                      className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-[2px] transition-colors cursor-pointer ${
                        activeTab === "statuses"
                          ? "border-primary text-primary"
                          : "border-transparent text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Status List
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("transitions")}
                      className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-[2px] transition-colors cursor-pointer ${
                        activeTab === "transitions"
                          ? "border-primary text-primary"
                          : "border-transparent text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Transition Flow
                    </button>
                  </div>

                  {activeTab === "statuses" ? (
                    <WorkflowStatusEditor
                      type={item.type}
                      typeLabel={item.label}
                      initialStatuses={currentTypeStatuses}
                      onSave={async (statuses, statusMappings) => {
                        await updateMutation.mutateAsync({
                          workspaceId,
                          type: item.type,
                          statuses,
                          statusMappings,
                        });
                      }}
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center py-10 border border-dashed rounded-lg bg-muted/10 space-y-3">
                      <div className="flex items-center gap-4 text-muted-foreground">
                        <div className="px-3 py-1.5 rounded-md border bg-card text-xs font-medium">
                          To Do
                        </div>
                        <span className="text-muted-foreground">➔</span>
                        <div className="px-3 py-1.5 rounded-md border bg-card text-xs font-medium">
                          In Progress
                        </div>
                        <span className="text-muted-foreground">➔</span>
                        <div className="px-3 py-1.5 rounded-md border bg-card text-xs font-medium">
                          Done
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground text-center">
                        Transition flow paths are automatically inherited from
                        the status structure.
                      </p>
                    </div>
                  )}
                </AccordionContent>
              </AccordionItem>
            );
          })}
        </Accordion>
      )}
    </div>
  );
}
