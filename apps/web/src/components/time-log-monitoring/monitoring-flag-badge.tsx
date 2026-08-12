import { Badge } from "@/components/ui/badge";

type FlagPresentation = {
  label: string;
  variant: "error" | "info" | "outline" | "warning";
};

const flagPresentations = {
  cross_midnight: {
    label: "Cross-midnight entry",
    variant: "warning",
  },
  excessive_entry: {
    label: "Long time entry",
    variant: "warning",
  },
  future_entry: {
    label: "Future-dated entry",
    variant: "error",
  },
  invalid_duration: {
    label: "Invalid duration",
    variant: "error",
  },
  invalid_time_range: {
    label: "Invalid time range",
    variant: "error",
  },
  late_submission: {
    label: "Late submission",
    variant: "warning",
  },
  worked_non_working_day: {
    label: "Logged on non-working day",
    variant: "info",
  },
} satisfies Record<string, FlagPresentation>;

function fallbackLabel(flag: string) {
  const label = flag.replaceAll("_", " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function MonitoringFlagBadge({ flag }: { flag: string }) {
  const presentation =
    flagPresentations[flag as keyof typeof flagPresentations];

  return (
    <Badge size="sm" variant={presentation?.variant ?? "outline"}>
      {presentation?.label ?? fallbackLabel(flag)}
    </Badge>
  );
}
