import { createFileRoute } from "@tanstack/react-router";
import {
  Bookmark,
  Bug,
  CheckSquare,
  Copy,
  FlaskConical,
  GitBranch,
  GitPullRequest,
  HelpCircle,
  Lock,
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
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { ResolveConflictsModal } from "@/components/workflow/resolve-conflicts-modal";
import { WorkflowStatusEditor } from "@/components/workflow/workflow-status-editor";
import type { ConflictItem } from "@/fetchers/workflow-status/check-project-conflicts";
import { useGetProjectWorkflow } from "@/hooks/queries/workflow-status/use-get-project-workflow";
import { useResolveProjectConflicts } from "@/hooks/queries/workflow-status/use-resolve-project-conflicts";
import { useToggleProjectScheme } from "@/hooks/queries/workflow-status/use-toggle-project-scheme";
import { useUpdateProjectWorkflow } from "@/hooks/queries/workflow-status/use-update-project-workflow";
import { useWorkspacePermission } from "@/hooks/use-workspace-permission";
import { toast } from "@/lib/toast";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/settings/projects/$projectId/workflow",
)({
  component: ProjectWorkflowRouteComponent,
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

function ProjectWorkflowRouteComponent() {
  const { projectId } = Route.useParams();
  const { role } = useWorkspacePermission();
  const canManage = role === "owner" || role === "admin";

  const { data: projectWorkflowData, isLoading } =
    useGetProjectWorkflow(projectId);
  const toggleMutation = useToggleProjectScheme();
  const updateMutation = useUpdateProjectWorkflow();
  const resolveMutation = useResolveProjectConflicts();

  const [conflictsModalOpen, setConflictsModalOpen] = useState(false);
  const [conflictItems, setConflictItems] = useState<ConflictItem[]>([]);

  const [activeType, setActiveType] = useState<string>("epic");
  const [activeTab, setActiveTab] = useState<"statuses" | "transitions">(
    "statuses",
  );

  const applyWorkflowScheme = projectWorkflowData?.applyWorkflowScheme ?? true;
  const statusesData = projectWorkflowData?.statuses ?? [];

  const handleToggle = async (checked: boolean) => {
    if (!canManage) return;

    try {
      await toggleMutation.mutateAsync({
        projectId,
        applyWorkflowScheme: checked,
      });
      toast.success("Workflow Settings Updated", {
        description: checked
          ? "Project is now inheriting the Workspace Workflow Scheme."
          : "Project workflow customized.",
      });
    } catch (err: unknown) {
      const errorObj = err as {
        conflictsData?: { hasConflicts: boolean; conflicts: ConflictItem[] };
        message?: string;
      };
      if (
        errorObj?.conflictsData?.hasConflicts &&
        errorObj?.conflictsData?.conflicts
      ) {
        setConflictItems(errorObj.conflictsData.conflicts);
        setConflictsModalOpen(true);
      } else {
        toast.error("Error updating workflow settings", {
          description:
            errorObj?.message ||
            "Failed to update project workflow scheme toggle.",
        });
      }
    }
  };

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
    <>
      <PageTitle title="Project Workflow Settings" />
      <div className="flex flex-col gap-6 py-2 pr-6">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <GitBranch className="h-5 w-5 text-primary" />
            <h1 className="text-2xl font-semibold">
              Project Workflow Settings
            </h1>
          </div>
          <p className="text-sm text-muted-foreground">
            Configure custom workflows or inherit the standardized Workspace
            Scheme for each Issue Type.
          </p>
        </div>

        <Separator />

        {isLoading ? (
          <div className="flex justify-center items-center py-20">
            <div className="flex flex-col items-center gap-3">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
              <p className="text-xs text-muted-foreground">
                Loading project workflow...
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* TOGGLE CARD */}
            <Card className="border bg-card p-4 shadow-2xs">
              <CardContent className="p-0 flex items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold">
                      Apply Workspace Workflow Scheme
                    </span>
                    {applyWorkflowScheme ? (
                      <Badge variant="info" className="text-[10px]">
                        Inherited from Workspace
                      </Badge>
                    ) : (
                      <Badge variant="warning" className="text-[10px]">
                        Customized for Project
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    When enabled, this project inherits status configurations
                    directly from Workspace Settings. Disable to customize
                    statuses for this project.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {!canManage && (
                    <Lock className="h-4 w-4 text-muted-foreground" />
                  )}
                  <Switch
                    checked={applyWorkflowScheme}
                    disabled={!canManage || toggleMutation.isPending}
                    onCheckedChange={handleToggle}
                  />
                </div>
              </CardContent>
            </Card>

            {/* STATUSES ACCORDION */}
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
                          readOnly={applyWorkflowScheme || !canManage}
                          initialStatuses={currentTypeStatuses}
                          onSave={async (statuses, statusMappings) => {
                            await updateMutation.mutateAsync({
                              projectId,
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
                            Transition flow paths are automatically inherited
                            from the status structure.
                          </p>
                        </div>
                      )}
                    </AccordionContent>
                  </AccordionItem>
                );
              })}
            </Accordion>
          </div>
        )}
      </div>

      {/* RESOLVE CONFLICTS MODAL */}
      <ResolveConflictsModal
        open={conflictsModalOpen}
        onOpenChange={setConflictsModalOpen}
        conflicts={conflictItems}
        onResolve={async (mappings) => {
          await resolveMutation.mutateAsync({
            projectId,
            mappings,
          });
        }}
      />
    </>
  );
}
