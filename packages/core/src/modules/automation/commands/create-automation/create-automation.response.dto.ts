import type { AutomationErrors } from "@repo/core/modules/automation/domain/automation/automation.types";
import type { AutomationDetailResponseDto } from "@repo/core/modules/automation/queries/get-automation/get-automation.response.dto";

export interface SavedAutomationResponseDto {
  automation: AutomationDetailResponseDto | null;
  errors: AutomationErrors | null;
}
