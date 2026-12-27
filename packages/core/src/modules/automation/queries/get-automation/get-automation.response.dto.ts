import type { AutomationResponseDto } from "@repo/core/modules/automation/queries/list-automations/list-automations.response.dto";

export interface AutomationDetailResponseDto extends AutomationResponseDto {
  launchText: string | null;
  inputs: Readonly<Record<string, string>>;
  secretInputs: readonly { name: string; kept: boolean }[];
}
