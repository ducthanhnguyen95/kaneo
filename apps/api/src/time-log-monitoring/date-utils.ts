const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

function partsInTimeZone(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);

  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour: value("hour"),
    minute: value("minute"),
    second: value("second"),
  };
}

export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format();
    return true;
  } catch {
    return false;
  }
}

export function isValidLocalDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value)
  );
}

export function isValidLocalTime(value: string): boolean {
  return TIME_PATTERN.test(value);
}

export function formatLocalDate(date: Date, timezone: string): string {
  const { year, month, day } = partsInTimeZone(date, timezone);
  return `${year.toString().padStart(4, "0")}-${month
    .toString()
    .padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
}

export function addLocalDays(localDate: string, days: number): string {
  const date = new Date(`${localDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function localDateWeekday(localDate: string): number {
  const day = new Date(`${localDate}T00:00:00.000Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

export function enumerateLocalDates(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let current = from; current <= to; current = addLocalDays(current, 1)) {
    dates.push(current);
  }
  return dates;
}

export function zonedLocalDateTimeToUtc(
  localDate: string,
  localTime: string,
  timezone: string,
): Date {
  const [year, month, day] = localDate.split("-").map(Number);
  const [hour, minute] = localTime.split(":").map(Number);
  const desiredUtcShape = Date.UTC(
    year ?? 0,
    (month ?? 1) - 1,
    day ?? 1,
    hour ?? 0,
    minute ?? 0,
    0,
  );
  let guess = new Date(desiredUtcShape);

  for (let iteration = 0; iteration < 3; iteration += 1) {
    const actual = partsInTimeZone(guess, timezone);
    const actualUtcShape = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second,
    );
    guess = new Date(guess.getTime() + desiredUtcShape - actualUtcShape);
  }

  return guess;
}

export function utcBoundsForLocalDate(localDate: string, timezone: string) {
  return {
    from: zonedLocalDateTimeToUtc(localDate, "00:00", timezone),
    to: zonedLocalDateTimeToUtc(addLocalDays(localDate, 1), "00:00", timezone),
  };
}

export function resolveSubmissionDeadline({
  localDate,
  workingDays,
  graceDays,
  deadlineTime,
  timezone,
}: {
  localDate: string;
  workingDays: number[];
  graceDays: number;
  deadlineTime: string;
  timezone: string;
}): Date {
  let deadlineDate = localDate;
  let remaining = graceDays;
  while (remaining > 0) {
    deadlineDate = addLocalDays(deadlineDate, 1);
    if (workingDays.includes(localDateWeekday(deadlineDate))) remaining -= 1;
  }
  return zonedLocalDateTimeToUtc(deadlineDate, deadlineTime, timezone);
}

export function defaultPeriodRange(
  period: string,
  timezone: string,
  now = new Date(),
) {
  const today = formatLocalDate(now, timezone);
  if (period === "today") return { from: today, to: today };
  if (period === "this_month")
    return { from: `${today.slice(0, 7)}-01`, to: today };
  if (period === "this_year")
    return { from: `${today.slice(0, 4)}-01-01`, to: today };
  const weekday = localDateWeekday(today);
  return { from: addLocalDays(today, -(weekday - 1)), to: today };
}
