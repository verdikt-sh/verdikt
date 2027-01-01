const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;
const MONTH_MS = 30 * DAY_MS;

const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

const LONG_DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
});

const UTC_DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

const UTC_MONTH = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  timeZone: "UTC",
});

const DAY_TIME = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

const AGO = new Intl.RelativeTimeFormat("en", {
  style: "narrow",
  numeric: "auto",
});

const DAYS_AGO = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

const AHEAD = new Intl.RelativeTimeFormat("en", { style: "short" });

export function formatDay(time: number): string {
  return DAY.format(time);
}

export function formatLongDay(time: number): string {
  return LONG_DAY.format(time);
}

export function formatDayTime(time: number): string {
  return DAY_TIME.format(time);
}

export function formatUtcDay(time: number): string {
  return UTC_DAY.format(time);
}

function dayOf(time: number): number {
  return new Date(time).setHours(0, 0, 0, 0);
}

export function formatDaysAgo(time: number, now: number): string {
  const days = Math.max(0, Math.round((dayOf(now) - dayOf(time)) / DAY_MS));
  const said = DAYS_AGO.format(-days, "day");
  return `${said.charAt(0).toUpperCase()}${said.slice(1)}`;
}

export function formatUtcMonth(time: number): string {
  return UTC_MONTH.format(time);
}

export function formatAgo(elapsedMs: number): string {
  if (elapsedMs < MINUTE_MS) {
    return AGO.format(0, "second");
  }
  if (elapsedMs < HOUR_MS) {
    return AGO.format(-Math.floor(elapsedMs / MINUTE_MS), "minute");
  }
  if (elapsedMs < DAY_MS) {
    return AGO.format(-Math.floor(elapsedMs / HOUR_MS), "hour");
  }
  if (elapsedMs < MONTH_MS) {
    return AGO.format(-Math.floor(elapsedMs / DAY_MS), "day");
  }
  return AGO.format(-Math.floor(elapsedMs / MONTH_MS), "month");
}

export function formatMinutesAhead(aheadMs: number): string {
  return AHEAD.format(Math.ceil(aheadMs / MINUTE_MS), "minute").replace(
    /\.$/u,
    "",
  );
}
