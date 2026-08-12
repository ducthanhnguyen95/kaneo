import { HTTPException } from "hono/http-exception";

export const MAX_TIME_ENTRY_MINUTES = 1440;

export function resolveTimeEntryDuration({
  startTime,
  endTime,
  providedDuration,
}: {
  startTime: Date;
  endTime?: Date;
  providedDuration?: number;
}) {
  if (endTime && endTime < startTime) {
    throw new HTTPException(400, {
      message: "End time must be after start time",
    });
  }
  const duration = endTime
    ? Math.floor((endTime.getTime() - startTime.getTime()) / 60000)
    : (providedDuration ?? 0);
  if (duration < 0 || duration > MAX_TIME_ENTRY_MINUTES) {
    throw new HTTPException(400, {
      message: `Time entry duration must be between 0 and ${MAX_TIME_ENTRY_MINUTES} minutes`,
    });
  }
  return duration;
}
