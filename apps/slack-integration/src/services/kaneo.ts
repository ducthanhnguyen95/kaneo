import { env } from "../config/env";
import { log } from "../utils/logger";

export interface KaneoProject {
  id: string;
  name: string;
  workspaceId: string;
}

export interface KaneoUser {
  id: string;
  name: string;
  email: string;
}

const getKaneoUrl = () => env.KANEO_API_URL;

export interface KaneoWorkspace {
  id: string;
  name: string;
}

export interface KaneoLabel {
  id: string;
  name: string;
  color: string;
}

export interface KaneoColumn {
  slug: string;
  name: string;
}

export interface KaneoTaskType {
  value: string;
  label: string;
}

export interface KaneoPriority {
  value: string;
  label: string;
}

export async function getKaneoWorkspaces(): Promise<KaneoWorkspace[]> {
  try {
    const url = `${getKaneoUrl()}/api/integration/workspaces`;
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.KANEO_API_KEY || ""}`,
      },
    });

    if (!response.ok) {
      const errText = await response.text();
      log.error(`[Kaneo API] Error fetching workspaces: ${errText}`);
      return [];
    }

    return (await response.json()) as KaneoWorkspace[];
  } catch (error) {
    log.error("[Kaneo API] Network error fetching workspaces", error);
    return [];
  }
}

export async function getKaneoProjects(
  workspaceId?: string,
): Promise<KaneoProject[]> {
  try {
    let url = `${getKaneoUrl()}/api/integration/projects`;
    if (workspaceId) {
      url += `?workspaceId=${encodeURIComponent(workspaceId)}`;
    }
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.KANEO_API_KEY || ""}`,
      },
    });

    if (!response.ok) {
      const errText = await response.text();
      log.error(`[Kaneo API] Error fetching projects: ${errText}`);
      return [];
    }

    const projects = (await response.json()) as KaneoProject[];
    return projects;
  } catch (error) {
    log.error("[Kaneo API] Network error fetching projects", error);
    return [];
  }
}

export async function getKaneoProjectsGrouped(): Promise<
  Record<string, KaneoProject[]>
> {
  try {
    const url = `${getKaneoUrl()}/api/integration/projects/grouped`;
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.KANEO_API_KEY || ""}`,
      },
    });

    if (!response.ok) {
      const errText = await response.text();
      log.error(`[Kaneo API] Error fetching grouped projects: ${errText}`);
      return {};
    }

    return (await response.json()) as Record<string, KaneoProject[]>;
  } catch (error) {
    log.error("[Kaneo API] Network error fetching grouped projects", error);
    return {};
  }
}

export async function getKaneoLabelsGrouped(): Promise<
  Record<string, KaneoLabel[]>
> {
  try {
    const url = `${getKaneoUrl()}/api/integration/labels/grouped`;
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.KANEO_API_KEY || ""}`,
      },
    });

    if (!response.ok) {
      const errText = await response.text();
      log.error(`[Kaneo API] Error fetching grouped labels: ${errText}`);
      return {};
    }

    return (await response.json()) as Record<string, KaneoLabel[]>;
  } catch (error) {
    log.error("[Kaneo API] Network error fetching grouped labels", error);
    return {};
  }
}

export async function getKaneoWorkspaceLabels(
  workspaceId: string,
): Promise<KaneoLabel[]> {
  try {
    const url = `${getKaneoUrl()}/api/integration/workspaces/${encodeURIComponent(workspaceId)}/labels`;
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.KANEO_API_KEY || ""}`,
      },
    });

    if (!response.ok) {
      const errText = await response.text();
      log.error(`[Kaneo API] Error fetching labels: ${errText}`);
      return [];
    }

    return (await response.json()) as KaneoLabel[];
  } catch (error) {
    log.error("[Kaneo API] Network error fetching labels", error);
    return [];
  }
}

export async function getKaneoProjectLabels(
  projectId: string,
): Promise<KaneoLabel[]> {
  try {
    const url = `${getKaneoUrl()}/api/integration/projects/${encodeURIComponent(projectId)}/labels`;
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.KANEO_API_KEY || ""}`,
      },
    });

    if (!response.ok) {
      const errText = await response.text();
      log.error(`[Kaneo API] Error fetching project labels: ${errText}`);
      return [];
    }

    return (await response.json()) as KaneoLabel[];
  } catch (error) {
    log.error("[Kaneo API] Network error fetching project labels", error);
    return [];
  }
}

export async function getKaneoProjectColumns(
  projectId: string,
): Promise<KaneoColumn[]> {
  try {
    const url = `${getKaneoUrl()}/api/integration/projects/${encodeURIComponent(projectId)}/columns`;
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.KANEO_API_KEY || ""}`,
      },
    });

    if (!response.ok) {
      const errText = await response.text();
      log.error(`[Kaneo API] Error fetching columns: ${errText}`);
      return [];
    }

    return (await response.json()) as KaneoColumn[];
  } catch (error) {
    log.error("[Kaneo API] Network error fetching columns", error);
    return [];
  }
}

export async function getKaneoTaskTypes(): Promise<KaneoTaskType[]> {
  try {
    const url = `${getKaneoUrl()}/api/integration/task-types`;
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.KANEO_API_KEY || ""}`,
      },
    });

    if (!response.ok) {
      const errText = await response.text();
      log.error(`[Kaneo API] Error fetching task types: ${errText}`);
      return [];
    }

    return (await response.json()) as KaneoTaskType[];
  } catch (error) {
    log.error("[Kaneo API] Network error fetching task types", error);
    return [];
  }
}

export async function getKaneoPriorities(): Promise<KaneoPriority[]> {
  try {
    const url = `${getKaneoUrl()}/api/integration/priorities`;
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.KANEO_API_KEY || ""}`,
      },
    });

    if (!response.ok) {
      const errText = await response.text();
      log.error(`[Kaneo API] Error fetching priorities: ${errText}`);
      return [];
    }

    return (await response.json()) as KaneoPriority[];
  } catch (error) {
    log.error("[Kaneo API] Network error fetching priorities", error);
    return [];
  }
}

export async function validateKaneoProject(
  projectId: string,
): Promise<boolean> {
  try {
    const url = `${getKaneoUrl()}/api/integration/projects/${projectId}/validate`;
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.KANEO_API_KEY || ""}`,
      },
    });

    if (!response.ok) {
      log.error(`[Kaneo API] Error validating project: ${response.statusText}`);
      return false;
    }

    const result = (await response.json()) as { valid: boolean };
    return result.valid;
  } catch (error) {
    log.error("[Kaneo API] Network error validating project", error);
    return false;
  }
}

export async function getKaneoUserByEmail(
  email: string,
): Promise<KaneoUser | null> {
  try {
    const url = `${getKaneoUrl()}/api/integration/users/lookup?email=${encodeURIComponent(email)}`;
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.KANEO_API_KEY || ""}`,
      },
    });

    if (!response.ok) {
      log.error(`[Kaneo API] Error looking up user: ${response.statusText}`);
      return null;
    }

    const user = (await response.json()) as KaneoUser | null;
    return user;
  } catch (error) {
    log.error("[Kaneo API] Network error looking up user", error);
    return null;
  }
}

export async function getKaneoTask(taskId: string): Promise<any> {
  try {
    const url = `${getKaneoUrl()}/api/task/${taskId}`;
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.KANEO_API_KEY || ""}`,
      },
    });

    if (!response.ok) {
      log.error(
        `[Kaneo API] Error fetching task ${taskId}: ${response.statusText}`,
      );
      return null;
    }

    return await response.json();
  } catch (error) {
    log.error(`[Kaneo API] Network error fetching task ${taskId}`, error);
    return null;
  }
}

export async function getSlackIntegrationByProject(
  projectId: string,
): Promise<any> {
  try {
    const url = `${getKaneoUrl()}/api/slack-integration/project/${projectId}`;
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.KANEO_API_KEY || ""}`,
      },
    });

    if (!response.ok) {
      log.error(
        `[Kaneo API] Error fetching slack integration for project ${projectId}: ${response.statusText}`,
      );
      return null;
    }

    return await response.json();
  } catch (error) {
    log.error(
      `[Kaneo API] Network error fetching slack integration for project ${projectId}`,
      error,
    );
    return null;
  }
}
