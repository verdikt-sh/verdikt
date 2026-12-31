export const TRIGGER_FAILURES = ["offline", "down", "broken"] as const;

export type TriggerFailure = (typeof TRIGGER_FAILURES)[number];

export const TRIGGER_STOPS = [
  "key-refused",
  "tool-missing",
  "tool-changed",
  "tool-untrusted",
  "secret-missing",
  "burst",
  "too-many-runs",
] as const;

export type TriggerStop = (typeof TRIGGER_STOPS)[number];

const SETTLED_BY_TRUST: ReadonlySet<TriggerStop> = new Set([
  "tool-changed",
  "tool-untrusted",
]);

export function isSettledByTrust(stop: TriggerStop): boolean {
  return SETTLED_BY_TRUST.has(stop);
}
