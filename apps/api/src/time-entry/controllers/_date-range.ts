export type Period =
  | "today"
  | "this_week"
  | "this_month"
  | "this_year"
  | "custom";

function getPresetRange(period: Exclude<Period, "custom">): {
  from: Date;
  to: Date;
} {
  const now = new Date();

  switch (period) {
    case "today": {
      const from = new Date(now);
      from.setHours(0, 0, 0, 0);
      const to = new Date(now);
      to.setHours(23, 59, 59, 999);
      return { from, to };
    }
    case "this_week": {
      const day = now.getDay();
      const diffToMonday = (day + 6) % 7;
      const from = new Date(now);
      from.setDate(now.getDate() - diffToMonday);
      from.setHours(0, 0, 0, 0);
      const to = new Date(from);
      to.setDate(from.getDate() + 6);
      to.setHours(23, 59, 59, 999);
      return { from, to };
    }
    case "this_month": {
      const from = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      const to = new Date(
        now.getFullYear(),
        now.getMonth() + 1,
        0,
        23,
        59,
        59,
        999,
      );
      return { from, to };
    }
    case "this_year": {
      const from = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      const to = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
      return { from, to };
    }
  }
}

/**
 * Resolves a {from, to} window from a period preset or an explicit custom range.
 * Falls back to "this_week" when a custom range is requested without both bounds.
 */
export function resolveDateRange({
  period = "this_week",
  from: customFrom,
  to: customTo,
}: {
  period?: Period;
  from?: string;
  to?: string;
}): { from: Date; to: Date } {
  if (period === "custom" && customFrom && customTo) {
    const from = new Date(customFrom);
    from.setHours(0, 0, 0, 0);
    const to = new Date(customTo);
    to.setHours(23, 59, 59, 999);
    return { from, to };
  }

  return getPresetRange(period === "custom" ? "this_week" : period);
}
