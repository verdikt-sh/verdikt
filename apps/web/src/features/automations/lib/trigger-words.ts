import type {
  Automation,
  AutomationTrigger,
  Occurrence,
  TriggerEvent,
  TriggerFailure,
  TriggerReading,
  TriggerStop,
} from "@repo/sdk";

import { rhythmWords } from "~/features/automations/lib/trigger-rhythm";
import { needOf, stopWords } from "~/lib/automation-state";
import { messageOf } from "~/lib/messages";
import { clockOf, isToday, momentWords } from "~/lib/moment";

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

const RUNS_THE_SCRIPT = {
  "key-refused": true,
  "secret-missing": false,
  "tool-missing": false,
  "tool-changed": false,
  "tool-untrusted": false,
  burst: true,
  "too-many-runs": true,
} as const satisfies Record<TriggerStop["reason"], boolean>;

const FAILURES = {
  offline: "FAILURE.OFFLINE",
  down: "FAILURE.DOWN",
  broken: "FAILURE.BROKEN",
} as const satisfies Record<TriggerFailure["reason"], string>;

export function troubleOf(automation: Automation): string | null {
  return needOf(automation) ?? stopWords(automation);
}

export function failureWords({
  failure,
}: Pick<TriggerReading, "failure">): string | null {
  return failure === null ? null : messageOf(FAILURES[failure.reason]).text;
}

export function lastLookOf({
  lookedAt,
  failure,
  stop,
}: Pick<TriggerReading, "lookedAt" | "failure" | "stop">): string | null {
  const ran =
    failure?.reason !== "offline" &&
    (stop === null || RUNS_THE_SCRIPT[stop.reason]);
  return ran ? lookedAt : null;
}

export function looksWords(everyMinutes: number): string {
  return `Looks ${rhythmWords(everyMinutes)}`;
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

export function runName({ event, trigger }: Occurrence): string {
  return event?.title ?? UNNAMED[trigger];
}
