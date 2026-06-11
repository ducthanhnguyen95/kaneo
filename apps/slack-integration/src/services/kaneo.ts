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

export async function getKaneoProjects(): Promise<KaneoProject[]> {
  try {
    const url = `${getKaneoUrl()}/api/integration/projects`;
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
