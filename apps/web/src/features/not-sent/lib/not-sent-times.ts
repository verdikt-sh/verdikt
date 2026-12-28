import { isAroundToday, momentWords } from "~/lib/moment";

const MINUTE_MS = 60_000;

const AHEAD = new Intl.RelativeTimeFormat("en", { style: "short" });

export function sinceWords(since: string, now: Date): string {
  const at = new Date(since);
  const words = momentWords(at, now);
  return `since ${isAroundToday(at, now) ? words.toLocaleLowerCase("en") : words}`;
}

export function nextTryWords(nextAttemptAt: string, now: Date): string {
  const left = Date.parse(nextAttemptAt) - now.getTime();
  if (left <= 0) {
    return "Next try soon.";
  }
  return left < MINUTE_MS
    ? "Next try in less than a minute."
    : `Next try ${AHEAD.format(Math.ceil(left / MINUTE_MS), "minute").replace(/\.$/u, "")}.`;
}
