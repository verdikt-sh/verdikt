import type { FlowLevel } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LaunchAsk } from "@repo/core/modules/flow/domain/flow/launch-ask.types";

export interface FlowSummaryResponseDto {
  id: string;
  token: string;
  name: string;
  description: string | null;
  level: FlowLevel;
  repoPath: string | null;
  stepCount: number;
  launchAsk: LaunchAsk;
  onCheckout: boolean;
  launchable: boolean;
  problem: string | null;
  local: LocalCopyResponseDto | null;
}

export interface LocalCopyResponseDto {
  files: number;
  only: boolean;
  branch: string | null;
}

export interface ListFlowsResponseDto {
  flows: FlowSummaryResponseDto[];
}
