import type { FlowLevel } from "@repo/core/modules/flow/domain/flow/flow.types";

export interface FlowSummaryResponseDto {
  id: string;
  token: string;
  name: string;
  description: string | null;
  level: FlowLevel;
  repoPath: string | null;
  stepCount: number;
  launchable: boolean;
  problem: string | null;
  local: LocalCopyResponseDto | null;
  deletedLocally: boolean;
}

export interface LocalCopyResponseDto {
  files: number;
  only: boolean;
  outdated: boolean;
  branch: string | null;
}

export interface ListFlowsResponseDto {
  flows: FlowSummaryResponseDto[];
}
