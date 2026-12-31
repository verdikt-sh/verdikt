import type {
  Automation,
  AutomationTrigger,
  Occurrence,
  TriggerEvent,
  TriggerReading,
  TriggerStop,
} from "@repo/sdk";

import { needOf, stopOf } from "~/lib/automation-state";
import { formatCount } from "~/lib/format";
import { clockOf, isToday, momentWords } from "~/lib/moment";

const HOUR = 60;

const WHOSE = {
  mine: "from you only",
  chosen: "from the people you chose",
  everyone: "from everyone",
} as const satisfies Record<AutomationTrigger["whose"]["kind"], string>;

const UNNAMED = {
  event: "An event no longer kept",
  manual: "Run now",
  schedule: "On schedule",
  "catch-up": "On schedule",
} as const satisfies Record<Occurrence["trigger"], string>;

function stopReason(
  { reason }: Pick<TriggerStop, "reason">,
  { asked }: Pick<TriggerReading, "asked">,
): string {
  switch (reason) {
    case "key-refused":
      return "key refused";
    case "secret-missing":
      return "secret missing";
    case "tool-missing":
      return "tool missing";
    case "tool-changed":
      return "tool changed";
    case "tool-untrusted":
      return "tool not trusted";
    case "burst":
      return `${formatCount(asked)} at once`;
    case "too-many-runs":
      return "too many runs";
  }
}

export function troubleOf(automation: Automation): string | null {
  const need = needOf(automation);
  const { reading } = automation;
  const stop = stopOf(automation);
  return need !== null || stop === null || reading === null
    ? need
    : `Stopped: ${stopReason(stop, reading)}`;
}

export function looksWords(everyMinutes: number): string {
  if (everyMinutes === 1) {
    return "Looks every minute";
  }
  return everyMinutes === HOUR
    ? "Looks every hour"
    : `Looks every ${formatCount(everyMinutes)} minutes`;
}

export function lookMoment(instant: string, now: Date): string {
  const at = new Date(instant);
  return isToday(at, now) ? clockOf(at) : momentWords(at, now);
}

export function nextLookWords(nextLookAt: string, now: Date): string {
  return new Date(nextLookAt) <= now ? "now" : lookMoment(nextLookAt, now);
}

export function whoseWords({
  whose,
}: Pick<AutomationTrigger, "whose">): string {
  return WHOSE[whose.kind];
}

export function whoOf({ by }: Pick<TriggerEvent, "by">): string | null {
  return by === null ? null : (by.name ?? by.id);
}

export function queueOf(runs: readonly Occurrence[]): readonly Occurrence[] {
  return runs
    .filter(({ status }) => status === "queued")
    .toSorted(
      (one, other) =>
        (one.event?.at ?? "").localeCompare(other.event?.at ?? "") ||
        one.id.localeCompare(other.id),
    );
}

export function runName({ event, trigger }: Occurrence): string {
  return event?.title ?? UNNAMED[trigger];
}
