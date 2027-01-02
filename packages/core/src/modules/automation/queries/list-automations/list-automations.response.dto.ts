import type {
  AutomationFlowLevel,
  AutomationPause,
  AutomationRepo,
  AutomationStart,
} from "@repo/core/modules/automation/domain/automation/automation.types";
import type {
  TriggerFailure,
  TriggerStop,
} from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.types";
import type { OccurrenceResponseDto } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";

export interface AutomationFlowResponseDto {
  id: string | null;
  level: AutomationFlowLevel;
  name: string;
}

export interface TriggerTroubleResponseDto<Reason> {
  reason: Reason;
  since: Date;
  problem: string | null;
}

export interface TriggerReadingResponseDto {
  lookedAt: Date | null;
  nextLookAt: Date | null;
  failure: TriggerTroubleResponseDto<TriggerFailure> | null;
  stop: TriggerTroubleResponseDto<TriggerStop> | null;
  queued: number;
  asked: number;
}

export interface AutomationResponseDto {
  id: string;
  name: string;
  flow: AutomationFlowResponseDto;
  repo: AutomationRepo;
  starts: AutomationStart;
  enabled: boolean;
  pause: AutomationPause | null;
  nextRunAt: Date | null;
  runsHere: boolean;
  repoMissing: boolean;
  missingSecrets: readonly string[];
  reading: TriggerReadingResponseDto | null;
  lastRun: OccurrenceResponseDto | null;
  runs: OccurrenceResponseDto[];
}
