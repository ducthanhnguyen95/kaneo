export type TargetStatusPayload = {
  name: string;
  aliases: string[];
};

export function normalizeStatusKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[-_\s]+/g, "");
}

function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * Read both generations of transition payload:
 * - new: targetStatusName + targetStatusAliases
 * - legacy: targetStatus
 */
export function getTargetStatusPayload(
  payload: Record<string, unknown>,
): TargetStatusPayload | null {
  const canonicalName = stringValue(payload.targetStatusName);
  const legacyTarget = stringValue(payload.targetStatus);
  const name = canonicalName ?? legacyTarget;
  if (!name) {
    return null;
  }

  const aliases = Array.isArray(payload.targetStatusAliases)
    ? payload.targetStatusAliases
        .map(stringValue)
        .filter((value): value is string => Boolean(value))
    : [];

  if (legacyTarget && legacyTarget !== name) {
    aliases.push(legacyTarget);
  }

  return {
    name,
    aliases: [...new Set(aliases)],
  };
}

function humanizeLegacyStatus(value: string): string {
  const trimmed = value.trim();
  if (!/[-_]/.test(trimmed)) {
    return trimmed;
  }

  return trimmed
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/**
 * Resolve a Jira target while remaining compatible with status mappings saved
 * before workflow_status existed. Exact keys win; normalized matching then
 * bridges "in-review", "in_review", and "In Review". Explicit aliases cover
 * custom slugs whose text differs from the workflow status name.
 */
export function resolveTargetStatusName(
  target: TargetStatusPayload,
  statusMapping: Record<string, string> | undefined,
): string {
  const candidates = [target.name, ...target.aliases];

  for (const candidate of candidates) {
    const mapped = statusMapping?.[candidate]?.trim();
    if (mapped) {
      return mapped;
    }
  }

  if (statusMapping) {
    const normalizedCandidates = new Set(candidates.map(normalizeStatusKey));
    for (const [key, value] of Object.entries(statusMapping)) {
      const mapped = value.trim();
      if (mapped && normalizedCandidates.has(normalizeStatusKey(key))) {
        return mapped;
      }
    }
  }

  return humanizeLegacyStatus(target.name);
}

export function looksLikeWorkflowStatusId(value: string): boolean {
  return (
    /^status_[a-f0-9]{16,}$/i.test(value.trim()) ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value.trim(),
    )
  );
}
