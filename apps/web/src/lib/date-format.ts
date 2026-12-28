const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const MONTH_MS = 30 * DAY_MS;

const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

const UTC_DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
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

const AHEAD = new Intl.RelativeTimeFormat("en", { style: "short" });

export function formatDay(time: number): string {
  return DAY.format(time);
}

export function formatDayTime(time: number): string {
  return DAY_TIME.format(time);
}

export function formatUtcDay(time: number): string {
  return UTC_DAY.format(time);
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
