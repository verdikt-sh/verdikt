import type { TriggerTool } from "@repo/core/modules/tool/tool.service";

export interface TrustTriggerToolResponseDto {
  outcome: "trusted" | "changed" | "missing" | "not-personal";
  tool: TriggerTool | null;
}
