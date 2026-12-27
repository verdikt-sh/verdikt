import { capitalized } from "~/lib/capitalized";
import { formatDay } from "~/lib/date-format";

const DAY_MS = 24 * 60 * 60 * 1000;

const YEAR_SHOWN_AFTER_DAYS = 300;

const RELATIVE = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

const WEEKDAY = new Intl.DateTimeFormat("en-GB", { weekday: "short" });

const YEAR = new Intl.DateTimeFormat("en-GB", { year: "numeric" });

const CLOCK = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function midnightOf(at: Date): number {
  return Date.UTC(at.getFullYear(), at.getMonth(), at.getDate());
}

function daysBetween(at: Date, now: Date): number {
  return Math.round((midnightOf(at) - midnightOf(now)) / DAY_MS);
}

export function clockOf(at: Date): string {
  return CLOCK.format(at);
}

export function isToday(at: Date, now: Date): boolean {
  return daysBetween(at, now) === 0;
}

export function isAroundToday(at: Date, now: Date): boolean {
  return Math.abs(daysBetween(at, now)) <= 1;
}

export function momentDay(at: Date, now: Date): string {
  const days = daysBetween(at, now);
  if (isAroundToday(at, now)) {
    return capitalized(RELATIVE.format(days, "day"));
  }
  const day = `${WEEKDAY.format(at)} ${formatDay(at.getTime())}`;
  return Math.abs(days) > YEAR_SHOWN_AFTER_DAYS
    ? `${day} ${YEAR.format(at)}`
    : day;
}

export function momentWords(at: Date, now: Date): string {
  return `${momentDay(at, now)} ${clockOf(at)}`;
}
