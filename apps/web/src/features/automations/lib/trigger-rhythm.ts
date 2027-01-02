import { formatCount } from "~/lib/format";

const HOUR = 60;

export const RHYTHMS = [1, 5, 15, HOUR] as const;

export function rhythmWords(everyMinutes: number): string {
  if (everyMinutes === 1) {
    return "every minute";
  }
  return everyMinutes === HOUR
    ? "every hour"
    : `every ${formatCount(everyMinutes)} minutes`;
}
