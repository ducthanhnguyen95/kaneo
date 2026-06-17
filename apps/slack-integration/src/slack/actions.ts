import type { App } from "@slack/bolt";
import {
  getKaneoLabelsGrouped,
  getKaneoPriorities,
  getKaneoProjectLabels,
  getKaneoProjects,
  getKaneoProjectsGrouped,
  getKaneoTaskTypes,
  getKaneoWorkspaces,
  type KaneoLabel,
  type KaneoPriority,
  type KaneoProject,
  type KaneoTaskType,
  type KaneoWorkspace,
} from "../services/kaneo";
import { log } from "../utils/logger";

interface CacheEntry<T> {
  data: T;
  expiry: number;
}

const projectsCache = new Map<string, CacheEntry<KaneoProject[]>>();
const labelsCache = new Map<string, CacheEntry<KaneoLabel[]>>();

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

function getFromCache<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiry) {
    cache.delete(key);
    return null;
  }
  return entry.data;
}

function setToCache<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  data: T,
): void {
  cache.set(key, {
    data,
    expiry: Date.now() + CACHE_TTL_MS,
  });
}

async function getProjectsForWorkspace(
  workspaceId: string,
): Promise<KaneoProject[]> {
  const cached = getFromCache(projectsCache, workspaceId);
  if (cached) return cached;
  const projects = await getKaneoProjects(workspaceId);
  setToCache(projectsCache, workspaceId, projects);
  return projects;
}

async function getLabelsForProject(projectId: string): Promise<KaneoLabel[]> {
  const cached = getFromCache(labelsCache, projectId);
  if (cached) return cached;
  const labels = await getKaneoProjectLabels(projectId);
  setToCache(labelsCache, projectId, labels);
  return labels;
}

function buildModalBlocks({
  workspaces,
  selectedWorkspaceId,
  projects = [],
  selectedProjectId,
  labels = [],
  selectedLabelIds = [],
  taskTypes = [],
  selectedType,
  priorities = [],
  selectedPriority,
  titleVal = "",
  descVal = "",
  selectedSlackUser,
  startDateVal,
  dueDateVal,
}: {
  workspaces: KaneoWorkspace[];
  selectedWorkspaceId?: string;
  projects?: KaneoProject[];
  selectedProjectId?: string;
  labels?: KaneoLabel[];
  selectedLabelIds?: string[];
  taskTypes: KaneoTaskType[];
  selectedType?: string;
  priorities: KaneoPriority[];
  selectedPriority?: string;
  titleVal?: string;
  descVal?: string;
  selectedSlackUser?: string;
  startDateVal?: string;
  dueDateVal?: string;
}) {
  const blocks: any[] = [];

  // 1. Workspace Block
  const workspaceOptions = workspaces.map((w) => ({
    text: { type: "plain_text" as const, text: w.name.slice(0, 75) },
    value: w.id,
  }));
  const initialWorkspace = selectedWorkspaceId
    ? workspaceOptions.find((o) => o.value === selectedWorkspaceId)
    : undefined;

  blocks.push({
    type: "input",
    block_id: "workspace_block",
    dispatch_action: true,
    element: {
      type: "static_select",
      action_id: "workspace_select",
      placeholder: { type: "plain_text" as const, text: "Select workspace..." },
      options: workspaceOptions,
      ...(initialWorkspace ? { initial_option: initialWorkspace } : {}),
    },
    label: { type: "plain_text" as const, text: "Workspace" },
  });

  // 2. Project Block
  const projectOptions =
    projects.length > 0
      ? projects.map((p) => ({
          text: { type: "plain_text" as const, text: p.name.slice(0, 75) },
          value: p.id,
        }))
      : [
          {
            text: {
              type: "plain_text" as const,
              text: "Select workspace first",
            },
            value: "placeholder",
          },
        ];
  const initialProject = selectedProjectId
    ? projectOptions.find((o) => o.value === selectedProjectId)
    : undefined;

  blocks.push({
    type: "input",
    block_id: selectedWorkspaceId
      ? `project_block_${selectedWorkspaceId}`
      : "project_block",
    dispatch_action: true,
    element: {
      type: "static_select",
      action_id: "project_select",
      placeholder: { type: "plain_text" as const, text: "Select project..." },
      options: projectOptions,
      ...(initialProject ? { initial_option: initialProject } : {}),
    },
    label: { type: "plain_text" as const, text: "Project" },
  });

  blocks.push({ type: "divider" });

  // 3. Task Title
  blocks.push({
    type: "input",
    block_id: "task_title_block",
    element: {
      type: "plain_text_input",
      action_id: "task_title_input",
      placeholder: { type: "plain_text" as const, text: "Enter task title..." },
      ...(titleVal ? { initial_value: titleVal } : {}),
    },
    label: { type: "plain_text" as const, text: "Task Title" },
  });

  // 4. Description
  blocks.push({
    type: "input",
    block_id: "task_description_block",
    optional: true,
    element: {
      type: "plain_text_input",
      action_id: "task_description_input",
      multiline: true,
      placeholder: {
        type: "plain_text" as const,
        text: "Add a description for your task...",
      },
      ...(descVal ? { initial_value: descVal } : {}),
    },
    label: { type: "plain_text" as const, text: "Description (optional)" },
  });

  blocks.push({ type: "divider" });

  // 5. Section Header for attributes
  blocks.push({
    type: "section",
    text: { type: "mrkdwn", text: "*Properties*" },
  });

  // 6. Type dropdown
  const typeOptions = taskTypes.map((t) => ({
    text: { type: "plain_text" as const, text: t.label },
    value: t.value,
  }));
  const initialType = selectedType
    ? typeOptions.find((o) => o.value === selectedType)
    : typeOptions.find((o) => o.value === "task");

  blocks.push({
    type: "input",
    block_id: "task_type_block",
    element: {
      type: "static_select",
      action_id: "task_type_select",
      options: typeOptions,
      ...(initialType ? { initial_option: initialType } : {}),
    },
    label: { type: "plain_text" as const, text: "Type" },
  });

  // 7. Priority dropdown
  const priorityOptions = priorities.map((p) => ({
    text: { type: "plain_text" as const, text: p.label },
    value: p.value,
  }));
  const initialPriority = selectedPriority
    ? priorityOptions.find((o) => o.value === selectedPriority)
    : priorityOptions.find((o) => o.value === "no-priority");

  blocks.push({
    type: "input",
    block_id: "task_priority_block",
    element: {
      type: "static_select",
      action_id: "task_priority_select",
      options: priorityOptions,
      ...(initialPriority ? { initial_option: initialPriority } : {}),
    },
    label: { type: "plain_text" as const, text: "Priority" },
  });

  // 8. Assignee users_select
  blocks.push({
    type: "input",
    block_id: "task_assignee_block",
    optional: true,
    element: {
      type: "users_select",
      action_id: "task_assignee_input",
      placeholder: { type: "plain_text" as const, text: "Select assignee..." },
      ...(selectedSlackUser ? { initial_user: selectedSlackUser } : {}),
    },
    label: { type: "plain_text" as const, text: "Assignee" },
  });

  // 9. Dates (Start date & Due date side-by-side in actions block)
  blocks.push({
    type: "actions",
    block_id: "task_dates_block",
    elements: [
      {
        type: "datepicker",
        action_id: "task_start_date_input",
        placeholder: { type: "plain_text" as const, text: "Start date" },
        ...(startDateVal ? { initial_date: startDateVal } : {}),
      },
      {
        type: "datepicker",
        action_id: "task_due_date_input",
        placeholder: { type: "plain_text" as const, text: "Due date" },
        ...(dueDateVal ? { initial_date: dueDateVal } : {}),
      },
    ],
  });

  // 10. Labels block (multi-select, always shown)
  const labelOptions =
    labels.length > 0
      ? labels.map((l) => ({
          text: { type: "plain_text" as const, text: l.name.slice(0, 75) },
          value: l.id,
        }))
      : [
          {
            text: { type: "plain_text" as const, text: "No labels found" },
            value: "placeholder",
          },
        ];
  const initialLabels = selectedLabelIds
    ? labelOptions.filter((o) => selectedLabelIds.includes(o.value))
    : [];

  blocks.push({
    type: "input",
    block_id: selectedProjectId
      ? `task_labels_block_${selectedProjectId}`
      : "task_labels_block",
    optional: true,
    element: {
      type: "multi_static_select",
      action_id: "task_labels_select",
      placeholder: { type: "plain_text" as const, text: "Select labels..." },
      options: labelOptions,
      ...(initialLabels.length > 0 ? { initial_options: initialLabels } : {}),
    },
    label: { type: "plain_text" as const, text: "Labels" },
  });

  return blocks;
}

function extractCurrentFormValues(
  viewStateValues: any,
  selectedWorkspaceId?: string,
  selectedProjectId?: string,
) {
  const titleVal =
    viewStateValues?.task_title_block?.task_title_input?.value || "";
  const descVal =
    viewStateValues?.task_description_block?.task_description_input?.value ||
    "";
  const selectedType =
    viewStateValues?.task_type_block?.task_type_select?.selected_option?.value;
  const selectedPriority =
    viewStateValues?.task_priority_block?.task_priority_select?.selected_option
      ?.value;
  const selectedSlackUser =
    viewStateValues?.task_assignee_block?.task_assignee_input?.selected_user;
  const startDateVal =
    viewStateValues?.task_dates_block?.task_start_date_input?.selected_date;
  const dueDateVal =
    viewStateValues?.task_dates_block?.task_due_date_input?.selected_date;

  // For project selection, block_id is `project_block_${selectedWorkspaceId}`
  let extractedProjectId = selectedProjectId;
  if (selectedWorkspaceId) {
    const projectBlockKey = `project_block_${selectedWorkspaceId}`;
    if (viewStateValues?.[projectBlockKey]) {
      extractedProjectId =
        viewStateValues[projectBlockKey]?.project_select?.selected_option
          ?.value;
    }
  }

  // For label selection, block_id is `task_labels_block_${extractedProjectId}`
  let selectedLabelIds: string[] = [];
  if (extractedProjectId) {
    const labelsBlockKey = `task_labels_block_${extractedProjectId}`;
    if (viewStateValues?.[labelsBlockKey]) {
      const rawLabelOptions =
        viewStateValues[labelsBlockKey]?.task_labels_select?.selected_options;
      selectedLabelIds = Array.isArray(rawLabelOptions)
        ? rawLabelOptions.map((opt: any) => opt.value)
        : [];
    }
  }

  return {
    titleVal,
    descVal,
    selectedType,
    selectedPriority,
    selectedSlackUser,
    startDateVal,
    dueDateVal,
    selectedLabelIds,
    selectedProjectId: extractedProjectId,
  };
}

export function registerActions(app: App): void {
  app.action("open_create_task_modal", async ({ ack, body, client }) => {
    await ack();
    try {
      const [
        workspaces,
        taskTypes,
        priorities,
        groupedProjects,
        groupedLabels,
      ] = await Promise.all([
        getKaneoWorkspaces(),
        getKaneoTaskTypes(),
        getKaneoPriorities(),
        getKaneoProjectsGrouped(),
        getKaneoLabelsGrouped(),
      ]);

      if (workspaces.length === 0) {
        await client.chat.postMessage({
          channel: body.user.id,
          text: "⚠️ No workspaces found in your Kaneo account or the API key is not configured correctly.",
        });
        return;
      }

      // Populate projectsCache and labelsCache
      const expiry = Date.now() + CACHE_TTL_MS;
      for (const [wId, projs] of Object.entries(groupedProjects)) {
        projectsCache.set(wId, { data: projs, expiry });
      }
      for (const [wId, projs] of Object.entries(groupedProjects)) {
        const workspaceLabels = groupedLabels[wId] || [];
        for (const proj of projs) {
          labelsCache.set(proj.id, { data: workspaceLabels, expiry });
        }
      }

      // Auto-select the first workspace
      const selectedWorkspaceId = workspaces[0].id;
      const projects = await getProjectsForWorkspace(selectedWorkspaceId);
      const selectedProjectId =
        projects.length > 0 ? projects[0].id : undefined;
      const labels = selectedProjectId
        ? await getLabelsForProject(selectedProjectId)
        : [];

      const modalBlocks = buildModalBlocks({
        workspaces,
        selectedWorkspaceId,
        projects,
        selectedProjectId,
        labels,
        taskTypes,
        priorities,
      });

      const channelId = (body as any).channel?.id || body.user.id;

      await client.views.open({
        trigger_id: (body as any).trigger_id,
        view: {
          type: "modal",
          callback_id: "create_task_modal_submit",
          private_metadata: JSON.stringify({ channel_id: channelId }),
          title: {
            type: "plain_text",
            text: "Kaneo - Create Task",
          },
          submit: {
            type: "plain_text",
            text: "Create Task",
          },
          close: {
            type: "plain_text",
            text: "Cancel",
          },
          blocks: modalBlocks,
        },
      });
    } catch (error: any) {
      log.error("Error opening modal", error);
      if (error.message?.includes("expired_trigger_id")) {
        try {
          await client.chat.postMessage({
            channel: body.user.id,
            text: "⚠️ Unable to open the task creation interface because the Slack response expired (more than 3 seconds). Please click *Create New Task* again.",
          });
        } catch (postError: any) {
          log.error("Error sending expiration notification message", postError);
        }
      }
    }
  });

  app.action("workspace_select", async ({ ack, body, action, client }) => {
    await ack();
    try {
      const view = (body as any).view;
      const values = view.state.values;
      const selectedWorkspaceId = (action as any).selected_option?.value;

      if (!selectedWorkspaceId) return;

      const [workspaces, projects, taskTypes, priorities] = await Promise.all([
        getKaneoWorkspaces(),
        getProjectsForWorkspace(selectedWorkspaceId),
        getKaneoTaskTypes(),
        getKaneoPriorities(),
      ]);

      const selectedProjectId =
        projects.length > 0 ? projects[0].id : undefined;
      const labels = selectedProjectId
        ? await getLabelsForProject(selectedProjectId)
        : [];

      const { selectedProjectId: _p, ...restFormValues } =
        extractCurrentFormValues(values, selectedWorkspaceId);

      const modalBlocks = buildModalBlocks({
        workspaces,
        selectedWorkspaceId,
        projects,
        selectedProjectId,
        labels,
        taskTypes,
        priorities,
        ...restFormValues,
        selectedLabelIds: [], // reset labels selection since we changed workspace
      });

      await client.views.update({
        view_id: view.id,
        hash: view.hash,
        view: {
          type: "modal",
          callback_id: "create_task_modal_submit",
          private_metadata: view.private_metadata,
          title: {
            type: "plain_text",
            text: "Kaneo - Create Task",
          },
          submit: {
            type: "plain_text",
            text: "Create Task",
          },
          close: {
            type: "plain_text",
            text: "Cancel",
          },
          blocks: modalBlocks,
        },
      });
    } catch (error) {
      log.error("Error handling workspace_select", error);
    }
  });

  app.action("project_select", async ({ ack, body, action, client }) => {
    await ack();
    try {
      const view = (body as any).view;
      const values = view.state.values;
      const selectedWorkspaceId =
        values.workspace_block.workspace_select.selected_option?.value;
      if (!selectedWorkspaceId) return;

      const selectedProjectId = (action as any).selected_option?.value;

      if (!selectedProjectId) return;

      const [workspaces, projects, labels, taskTypes, priorities] =
        await Promise.all([
          getKaneoWorkspaces(),
          getProjectsForWorkspace(selectedWorkspaceId),
          getLabelsForProject(selectedProjectId),
          getKaneoTaskTypes(),
          getKaneoPriorities(),
        ]);

      const { selectedProjectId: _p, ...restFormValues } =
        extractCurrentFormValues(
          values,
          selectedWorkspaceId,
          selectedProjectId,
        );

      const modalBlocks = buildModalBlocks({
        workspaces,
        selectedWorkspaceId,
        projects,
        selectedProjectId,
        labels,
        taskTypes,
        priorities,
        ...restFormValues,
        selectedLabelIds: [], // reset label selection when project changes
      });

      await client.views.update({
        view_id: view.id,
        hash: view.hash,
        view: {
          type: "modal",
          callback_id: "create_task_modal_submit",
          private_metadata: view.private_metadata,
          title: {
            type: "plain_text",
            text: "Kaneo - Create Task",
          },
          submit: {
            type: "plain_text",
            text: "Create Task",
          },
          close: {
            type: "plain_text",
            text: "Cancel",
          },
          blocks: modalBlocks,
        },
      });
    } catch (error) {
      log.error("Error handling project_select", error);
    }
  });

  // Register dummy action ack for other dropdown select events so Slack doesn't display warning icons
  app.action("task_type_select", async ({ ack }) => {
    await ack();
  });
  app.action("task_priority_select", async ({ ack }) => {
    await ack();
  });
  app.action("task_assignee_input", async ({ ack }) => {
    await ack();
  });
  app.action("task_start_date_input", async ({ ack }) => {
    await ack();
  });
  app.action("task_due_date_input", async ({ ack }) => {
    await ack();
  });
  app.action("task_labels_select", async ({ ack }) => {
    await ack();
  });

  app.action("help_btn", async ({ ack, respond }) => {
    await ack();
    await respond(
      "💡 *User Guide:* \n• Type `/kaneo` to open the control panel.\n• Type `/kaneo create [Task title]` to quickly create a task without the modal interface.",
    );
  });
}
