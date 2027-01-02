export const OCCURRENCE_TRIGGERS = [
  "schedule",
  "catch-up",
  "manual",
  "event",
] as const;

export type OccurrenceTrigger = (typeof OCCURRENCE_TRIGGERS)[number];

export const OCCURRENCE_STATES = [
  "queued",
  "starting",
  "held",
  "started",
  "missed",
  "skipped",
] as const;

export type OccurrenceState = (typeof OCCURRENCE_STATES)[number];

export type RunStatus =
  | "working"
  | "waiting"
  | "interrupted"
  | "done"
  | "failed"
  | "canceled";

export const HOLD_REASONS = [
  "scripts",
  "command",
  "secret",
  "sign-in",
  "model",
  "error",
] as const;

export type HoldReason = (typeof HOLD_REASONS)[number];

export const SKIP_REASONS = [
  "still-working",
  "by-you",
  "replaced",
  "paused",
  "unfit",
] as const;

export type SkipReason = (typeof SKIP_REASONS)[number];

export type OccurrenceReason = HoldReason | SkipReason;

export const LATE_REASONS = ["asleep", "closed"] as const;

export type LateReason = (typeof LATE_REASONS)[number];

export const OCCURRENCE_RESULTS = ["success", "failed", "canceled"] as const;

export type OccurrenceResult = (typeof OCCURRENCE_RESULTS)[number];

export interface HeldScript {
  script: string;
  reason: "new" | "changed";
}

export interface OccurrenceHold {
  reason: HoldReason;
  scripts: readonly HeldScript[];
  commands: readonly string[];
  secrets: readonly string[];
  servers: readonly string[];
  problem: string | null;
}

export const NOTHING_HELD: Omit<OccurrenceHold, "reason"> = {
  scripts: [],
  commands: [],
  secrets: [],
  servers: [],
  problem: null,
};

export interface FailedStep {
  number: number;
  name: string | null;
}

export interface OccurrenceMissed {
  count: number;
  to: Date;
}

export interface OccurrenceSettlement {
  result: OccurrenceResult;
  endedAt: Date;
  failedStep: FailedStep | null;
}
