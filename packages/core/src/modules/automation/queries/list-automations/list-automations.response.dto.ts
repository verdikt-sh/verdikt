import type {
  AutomationFlowLevel,
  AutomationPause,
  AutomationRepo,
  AutomationStart,
} from "@repo/core/modules/automation/domain/automation/automation.types";
import type { OccurrenceResponseDto } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";

export interface AutomationFlowResponseDto {
  id: string | null;
  level: AutomationFlowLevel;
  name: string;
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
  lastRun: OccurrenceResponseDto | null;
  runs: OccurrenceResponseDto[];
}
