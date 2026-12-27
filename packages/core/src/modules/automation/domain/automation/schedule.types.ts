export const SCHEDULE_PARTS = [
  "minute",
  "hour",
  "day-of-month",
  "month",
  "day-of-week",
] as const;

export type SchedulePart = (typeof SCHEDULE_PARTS)[number];

export const SCHEDULE_PROBLEM_REASONS = [
  "fields",
  "nickname",
  "unreadable",
  "out-of-range",
  "never",
] as const;

export type ScheduleProblemReason = (typeof SCHEDULE_PROBLEM_REASONS)[number];

export interface ScheduleProblem {
  reason: ScheduleProblemReason;
  part: SchedulePart | null;
  value: string;
}
