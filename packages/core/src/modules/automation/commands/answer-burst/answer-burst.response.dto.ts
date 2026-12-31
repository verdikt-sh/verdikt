import type { AutomationDetailResponseDto } from "@repo/core/modules/automation/queries/get-automation/get-automation.response.dto";

export interface AnswerBurstResponseDto {
  outcome: "answered" | "gone";
  queued: number;
  automation: AutomationDetailResponseDto | null;
}
