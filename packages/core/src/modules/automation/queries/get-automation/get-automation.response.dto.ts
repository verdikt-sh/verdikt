import type { AutomationAgent } from "@repo/core/modules/automation/domain/automation/automation.types";
import type { AutomationResponseDto } from "@repo/core/modules/automation/queries/list-automations/list-automations.response.dto";
import type {
  OccurrenceResponseDto,
  TriggerEventResponseDto,
} from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";

export interface AutomationDetailResponseDto extends AutomationResponseDto {
  launchText: string | null;
  agent: AutomationAgent | null;
  inputs: Readonly<Record<string, string>>;
  secretInputs: readonly { name: string; kept: boolean }[];
  needsEvent: boolean;
  askedEvents: TriggerEventResponseDto[];
  queued: OccurrenceResponseDto[];
}
