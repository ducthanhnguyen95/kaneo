import { CheckCircle, Loader2, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  useDeleteJiraIntegration,
  useSaveJiraIntegration,
  useUpdateJiraIntegration,
} from "@/hooks/mutations/jira/use-jira-integration";
import { useGetColumns } from "@/hooks/queries/column/use-get-columns";
import useGetJiraCredentialStatus from "@/hooks/queries/jira/use-get-jira-credential-status";
import useGetJiraIntegration from "@/hooks/queries/jira/use-get-jira-integration";
import useGetJiraIssueTypes from "@/hooks/queries/jira/use-get-jira-issue-types";
import useGetJiraProjects from "@/hooks/queries/jira/use-get-jira-projects";
import { toast } from "@/lib/toast";

export function JiraIntegrationSettings({ projectId }: { projectId: string }) {
  const { data: integration, isLoading } = useGetJiraIntegration(projectId);
  const { data: credentialStatus } = useGetJiraCredentialStatus();
  const { data: columns } = useGetColumns(projectId);
  const saveMutation = useSaveJiraIntegration();
  const updateMutation = useUpdateJiraIntegration();
  const deleteMutation = useDeleteJiraIntegration();

  const config = integration?.config ?? null;
  const isConnected = Boolean(integration);

  const [siteUrl, setSiteUrl] = useState("");
  const [projectKey, setProjectKey] = useState("");
  const [defaultIssueType, setDefaultIssueType] = useState("Task");
  const [createOnTaskCreated, setCreateOnTaskCreated] = useState(true);
  const [syncChanges, setSyncChanges] = useState(true);
  const [statusMapping, setStatusMapping] = useState<Record<string, string>>(
    {},
  );

  useEffect(() => {
    if (!config) {
      return;
    }
    setSiteUrl(config.siteUrl ?? "");
    setProjectKey(config.jiraProjectKey ?? "");
    setDefaultIssueType(config.defaultIssueType ?? "Task");
    setCreateOnTaskCreated(config.createIssueOnTaskCreated ?? true);
    // A single master switch controls all field syncing; status doubles as its
    // persisted proxy (defaults on for a fresh integration).
    setSyncChanges(config.syncFields?.status ?? true);
    setStatusMapping(config.statusMapping ?? {});
  }, [config]);

  // For a brand-new integration, prefill the site URL from the user's connected
  // Jira account so the project picker can load immediately.
  useEffect(() => {
    if (!config && !siteUrl && credentialStatus?.siteUrl) {
      setSiteUrl(credentialStatus.siteUrl);
    }
  }, [config, siteUrl, credentialStatus?.siteUrl]);

  const trimmedSite = siteUrl.trim();

  const projectsQuery = useGetJiraProjects(trimmedSite, Boolean(trimmedSite));
  const issueTypesQuery = useGetJiraIssueTypes(
    projectKey,
    trimmedSite,
    Boolean(trimmedSite && projectKey),
  );

  const projects = useMemo(
    () => projectsQuery.data ?? [],
    [projectsQuery.data],
  );
  const issueTypes = useMemo(
    // Flat strategy creates standard issues, not sub-tasks.
    () => (issueTypesQuery.data ?? []).filter((type) => !type.subtask),
    [issueTypesQuery.data],
  );
  const canPickProject = projects.length > 0;
  const canPickIssueType = issueTypes.length > 0;

  const sortedColumns = useMemo(
    () => [...(columns ?? [])].sort((a, b) => a.position - b.position),
    [columns],
  );

  const isBusy =
    saveMutation.isPending ||
    updateMutation.isPending ||
    deleteMutation.isPending;

  const handleSave = async () => {
    const trimmedKey = projectKey.trim();

    if (!trimmedSite || !trimmedKey) {
      toast.error("Site URL and project are required");
      return;
    }

    const cleanedMapping = Object.fromEntries(
      Object.entries(statusMapping)
        .map(([slug, name]) => [slug, name.trim()])
        .filter(([, name]) => name.length > 0),
    );

    try {
      await saveMutation.mutateAsync({
        projectId,
        data: {
          siteUrl: trimmedSite,
          jiraProjectKey: trimmedKey,
          defaultIssueType: defaultIssueType.trim() || "Task",
          createIssueOnTaskCreated: createOnTaskCreated,
          statusMapping: cleanedMapping,
          // Preserve advanced config the UI doesn't expose yet.
          priorityMapping: config?.priorityMapping,
          startDateFieldId: config?.startDateFieldId,
          // One master switch toggles syncing for every supported field.
          syncFields: {
            status: syncChanges,
            assignee: syncChanges,
            title: syncChanges,
            description: syncChanges,
            priority: syncChanges,
            comment: syncChanges,
            dueDate: syncChanges,
            startDate: syncChanges,
            estimate: syncChanges,
            attachment: syncChanges,
            labels: syncChanges,
          },
        },
      });
      toast.success("Jira integration saved");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save Jira config",
      );
    }
  };

  const handleToggleActive = async (checked: boolean) => {
    try {
      await updateMutation.mutateAsync({
        projectId,
        json: { isActive: checked },
      });
      toast.success(checked ? "Jira sync enabled" : "Jira sync paused");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to update Jira config",
      );
    }
  };

  const handleDelete = async () => {
    try {
      await deleteMutation.mutateAsync(projectId);
      setSiteUrl("");
      setProjectKey("");
      setDefaultIssueType("Task");
      setCreateOnTaskCreated(true);
      setSyncChanges(true);
      setStatusMapping({});
      toast.success("Jira integration removed");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to remove Jira config",
      );
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4 rounded-md border border-border bg-sidebar p-4">
        <div className="h-4 w-40 animate-pulse rounded bg-muted" />
        <div className="h-10 w-full animate-pulse rounded bg-muted" />
        <div className="h-10 w-full animate-pulse rounded bg-muted" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-4 rounded-md border border-border bg-sidebar p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-medium">Jira sync</h3>
            <p className="text-sm text-muted-foreground">
              Sync task status to a Jira project. Each user's changes sync under
              their own connected Jira identity.
            </p>
          </div>
          <div className="flex items-center gap-3">
            {isConnected && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <CheckCircle className="size-4 text-green-600" />
                <span>{integration?.isActive ? "Active" : "Paused"}</span>
              </div>
            )}
            <Switch
              checked={integration?.isActive ?? false}
              disabled={!isConnected || isBusy}
              onCheckedChange={handleToggleActive}
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="jira-site-url">Site URL</Label>
          <Input
            id="jira-site-url"
            onChange={(e) => setSiteUrl(e.target.value)}
            placeholder="https://your-company.atlassian.net"
            type="url"
            value={siteUrl}
          />
          {!credentialStatus?.connected && (
            <p className="text-xs text-muted-foreground">
              Connect your Jira account in Settings → Account → Jira to load
              projects automatically.
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="jira-project-key">Project</Label>
            {canPickProject ? (
              <Select
                onValueChange={(val) => setProjectKey(val ?? "")}
                value={projectKey}
              >
                <SelectTrigger className="w-full" id="jira-project-key">
                  <SelectValue placeholder="Select a project">
                    {projects.find((p) => p.key === projectKey)
                      ? `${projects.find((p) => p.key === projectKey)?.name} (${projectKey})`
                      : projectKey || "Select a project"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {projects.map((project) => (
                    <SelectItem key={project.key} value={project.key}>
                      {project.name} ({project.key})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                id="jira-project-key"
                onChange={(e) => setProjectKey(e.target.value)}
                placeholder="PROJ"
                value={projectKey}
              />
            )}
            {projectsQuery.isFetching && (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Loader2 className="size-3 animate-spin" /> Loading projects…
              </p>
            )}
            {projectsQuery.isError && (
              <p className="text-xs text-muted-foreground">
                Couldn't load projects from Jira — enter the project key
                manually.
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="jira-issue-type">Default issue type</Label>
            {canPickIssueType ? (
              <Select
                onValueChange={(val) => setDefaultIssueType(val ?? "")}
                value={defaultIssueType}
              >
                <SelectTrigger className="w-full" id="jira-issue-type">
                  <SelectValue placeholder="Select an issue type">
                    {defaultIssueType || "Select an issue type"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {issueTypes.map((type) => (
                    <SelectItem key={type.id} value={type.name}>
                      {type.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                id="jira-issue-type"
                onChange={(e) => setDefaultIssueType(e.target.value)}
                placeholder="Task"
                value={defaultIssueType}
              />
            )}
            {issueTypesQuery.isFetching && (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Loader2 className="size-3 animate-spin" /> Loading issue types…
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-3 rounded-md border border-border bg-sidebar p-4">
        <h3 className="font-medium">Sync options</h3>
        <div className="flex items-center justify-between rounded-md border px-3 py-2">
          <div className="space-y-0.5">
            <span className="text-sm font-medium">
              Create Jira issues for new tasks
            </span>
            <p className="text-xs text-muted-foreground">
              When a task is created, create a linked Jira issue and sync the
              values already set on it (description, priority, assignee,
              due/start date).
            </p>
          </div>
          <Switch
            checked={createOnTaskCreated}
            onCheckedChange={setCreateOnTaskCreated}
          />
        </div>
        <div className="flex items-center justify-between rounded-md border px-3 py-2">
          <div className="space-y-0.5">
            <span className="text-sm font-medium">Sync changes to Jira</span>
            <p className="text-xs text-muted-foreground">
              Sync later edits — status, title, description, priority, assignee,
              due/start date, estimate, comments, and attachments — to the
              linked Jira issue. Requires the task to have a linked issue.
            </p>
          </div>
          <Switch checked={syncChanges} onCheckedChange={setSyncChanges} />
        </div>
      </div>

      <div className="space-y-3 rounded-md border border-border bg-sidebar p-4">
        <div>
          <h3 className="font-medium">Status mapping</h3>
          <p className="text-sm text-muted-foreground">
            Map each Kaneo column to a Jira status name. Leave blank to use the
            column name as-is. The worker transitions the issue to the matching
            status.
          </p>
        </div>
        {sortedColumns.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            This project has no columns yet.
          </p>
        ) : (
          sortedColumns.map((column) => (
            <div
              className="grid grid-cols-2 items-center gap-3"
              key={column.id}
            >
              <Label className="text-sm" htmlFor={`jira-status-${column.slug}`}>
                {column.name}
              </Label>
              <Input
                id={`jira-status-${column.slug}`}
                onChange={(e) =>
                  setStatusMapping((prev) => ({
                    ...prev,
                    [column.slug]: e.target.value,
                  }))
                }
                placeholder={column.name}
                value={statusMapping[column.slug] ?? ""}
              />
            </div>
          ))
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button disabled={isBusy} onClick={handleSave} type="button">
          {isConnected ? "Save changes" : "Connect"}
        </Button>
        {isConnected && (
          <Button
            disabled={isBusy}
            onClick={handleDelete}
            type="button"
            variant="outline"
          >
            <Trash2 className="size-4" />
            Disconnect
          </Button>
        )}
      </div>
    </div>
  );
}
