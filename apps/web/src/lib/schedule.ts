import type { AutomationStart } from "@repo/sdk";

export const REPEATS = [
  "hour",
  "day",
  "weekday",
  "week",
  "month",
  "custom",
] as const;

export type Repeat = (typeof REPEATS)[number];

export type SchedulePick = { repeat: Repeat; at: string };

export const REPEAT_LABELS = {
  hour: "Every hour",
  day: "Every day",
  weekday: "Weekdays",
  week: "Every week",
  month: "Every month",
  custom: "Custom",
} as const satisfies Record<Repeat, string>;

export const DEFAULT_CRON = "0 8 * * 1-5";

export const DEFAULT_AT = "08:00";

const EVERY_HOUR = "0 * * * *";

const UNKNOWN_START = "0 0 30 2 *";

const DAILY = /^(\d{1,2}) (\d{1,2}) (\*|1) \* (\*|1-5|[0-7])$/u;

const TIME = /^(\d{1,2}):(\d{2})$/u;

const LAST_MINUTE = 59;

const LAST_HOUR = 23;

const REPEAT_OF_DAYS: Readonly<Record<string, Repeat>> = {
  "* *": "day",
  "* 1-5": "weekday",
  "* 1": "week",
  "1 *": "month",
};

const DAYS = [
  "Sundays",
  "Mondays",
  "Tuesdays",
  "Wednesdays",
  "Thursdays",
  "Fridays",
  "Saturdays",
  "Sundays",
] as const;

type TimedCron = { at: string; dayOfMonth: string; dayOfWeek: string };

function tidy(cron: string): string {
  return cron.trim().replace(/\s+/gu, " ");
}

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

function timedOf(cron: string): TimedCron | null {
  const [, minute, hour, dayOfMonth, dayOfWeek] = DAILY.exec(tidy(cron)) ?? [];
  if (
    minute === undefined ||
    hour === undefined ||
    dayOfMonth === undefined ||
    dayOfWeek === undefined ||
    Number(minute) > LAST_MINUTE ||
    Number(hour) > LAST_HOUR
  ) {
    return null;
  }
  return {
    at: `${twoDigits(Number(hour))}:${twoDigits(Number(minute))}`,
    dayOfMonth,
    dayOfWeek,
  };
}

export function takesTime(repeat: Repeat): boolean {
  return repeat !== "hour" && repeat !== "custom";
}

export function pickOf(cron: string, at: string): SchedulePick {
  if (tidy(cron) === EVERY_HOUR) {
    return { repeat: "hour", at };
  }
  const timed = timedOf(cron);
  const repeat =
    timed === null
      ? undefined
      : REPEAT_OF_DAYS[`${timed.dayOfMonth} ${timed.dayOfWeek}`];
  return timed === null || repeat === undefined
    ? { repeat: "custom", at }
    : { repeat, at: timed.at };
}

export function cronOf({ repeat, at }: SchedulePick): string | null {
  const [, hour, minute] = TIME.exec(at) ?? TIME.exec(DEFAULT_AT) ?? [];
  const time = `${Number(minute)} ${Number(hour)}`;
  switch (repeat) {
    case "hour":
      return EVERY_HOUR;
    case "day":
      return `${time} * * *`;
    case "weekday":
      return `${time} * * 1-5`;
    case "week":
      return `${time} * * 1`;
    case "month":
      return `${time} 1 * *`;
    case "custom":
      return null;
  }
}

function daysOf({ dayOfMonth, dayOfWeek }: TimedCron): string | null {
  if (dayOfMonth === "1") {
    return dayOfWeek === "*" ? "1st of the month" : null;
  }
  if (dayOfWeek === "*") {
    return REPEAT_LABELS.day;
  }
  return dayOfWeek === "1-5"
    ? REPEAT_LABELS.weekday
    : (DAYS[Number(dayOfWeek)] ?? null);
}

export function scheduleWords(cron: string): string {
  if (tidy(cron) === EVERY_HOUR) {
    return REPEAT_LABELS.hour;
  }
  const timed = timedOf(cron);
  const days = timed === null ? null : daysOf(timed);
  return timed === null || days === null
    ? tidy(cron)
    : `${days} at ${timed.at}`;
}

export function isUnknownStart(starts: AutomationStart): boolean {
  return starts.kind === "schedule" && tidy(starts.cron) === UNKNOWN_START;
}

export function startWords(starts: AutomationStart): string {
  if (isUnknownStart(starts)) {
    return "Needs a newer Verdikt";
  }
  return starts.kind === "schedule"
    ? scheduleWords(starts.cron)
    : starts.tool.name;
}
