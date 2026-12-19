import { capitalized } from "~/lib/capitalized";
import { formatDay } from "~/lib/date-format";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

function unitFormat(unit: "minute" | "hour" | "day" | "week") {
  return new Intl.NumberFormat("en", {
    style: "unit",
    unit,
    unitDisplay: "narrow",
  });
}

const minutes = unitFormat("minute");
const hours = unitFormat("hour");
const days = unitFormat("day");
const weeks = unitFormat("week");

export function formatAge(at: Date, now: Date): string {
  const elapsed = now.getTime() - at.getTime();
  if (elapsed < MINUTE) return relative.format(0, "second");
  if (elapsed < HOUR) return minutes.format(Math.floor(elapsed / MINUTE));
  if (elapsed < DAY) return hours.format(Math.floor(elapsed / HOUR));
  if (elapsed < 2 * DAY) return capitalized(relative.format(-1, "day"));
  if (elapsed < WEEK) return days.format(Math.floor(elapsed / DAY));
  if (elapsed < MONTH) return weeks.format(Math.floor(elapsed / WEEK));
  return `${Math.floor(elapsed / MONTH)}mo`;
}

export function formatAgeOrDay(at: Date, now: Date): string {
  return now.getTime() - at.getTime() < 2 * DAY
    ? formatAge(at, now)
    : formatDay(at.getTime());
}
