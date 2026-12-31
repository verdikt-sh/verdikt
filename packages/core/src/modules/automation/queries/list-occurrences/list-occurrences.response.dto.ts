import type {
  FailedStep,
  LateReason,
  OccurrenceHold,
  OccurrenceMissed,
  OccurrenceTrigger,
  RunStatus,
  SkipReason,
} from "@repo/core/modules/automation/domain/occurrence/occurrence.types";
import type { TriggerEventActor } from "@repo/core/modules/automation/domain/trigger-event/trigger-event.types";

export type RunStatusView = RunStatus;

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

export interface TriggerEventResponseDto {
  id: string;
  title: string;
  by: TriggerEventActor | null;
  at: Date;
}

export interface OccurrenceResponseDto {
  id: string;
  automationId: string;
  automationName: string;
  trigger: OccurrenceTrigger;
  event: TriggerEventResponseDto | null;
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
