import type {
  FailedStep,
  LateReason,
  OccurrenceHold,
  OccurrenceMissed,
  OccurrenceTrigger,
  SkipReason,
} from "@repo/core/modules/automation/domain/occurrence/occurrence.types";

export type RunStatusView =
  | "working"
  | "waiting"
  | "interrupted"
  | "done"
  | "failed"
  | "canceled";

export type OccurrenceStatus =
  | "queued"
  | "starting"
  | "held"
  | "missed"
  | "skipped"
  | RunStatusView;

export interface OccurrenceTask {
  id: string;
  place: "live" | "archived";
}

export interface OccurrenceResponseDto {
  id: string;
  automationId: string;
  automationName: string;
  trigger: OccurrenceTrigger;
  scheduledFor: Date | null;
  namedAt: Date;
  status: OccurrenceStatus;
  skipReason: SkipReason | null;
  lateReason: LateReason | null;
  missed: OccurrenceMissed | null;
  hold: OccurrenceHold | null;
  task: OccurrenceTask | null;
  step: number | null;
  steps: number | null;
  question: string | null;
  failedStep: FailedStep | null;
  startedAt: Date | null;
  endedAt: Date | null;
}

export interface OccurrencePageResponseDto {
  occurrences: OccurrenceResponseDto[];
  total: number;
  next: { namedAt: Date; id: string } | null;
}
