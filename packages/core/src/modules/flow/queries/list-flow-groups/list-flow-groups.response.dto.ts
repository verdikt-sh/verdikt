import type { FlowFileExtension } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type { FlowLevel } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FlowSummaryResponseDto } from "@repo/core/modules/flow/queries/list-flows/list-flows.response.dto";

export interface FlowChainLinkResponseDto {
  label: string;
  path: string | null;
}

export interface FlowEntryResponseDto extends FlowSummaryResponseDto {
  inputCount: number;
  chain: FlowChainLinkResponseDto[];
  extension: FlowFileExtension;
}

export interface FlowGroupResponseDto {
  kind: FlowLevel;
  repoPath: string | null;
  label: string;
  path: string;
  baseRefMissing: boolean;
  flows: FlowEntryResponseDto[];
}

export interface ListFlowGroupsResponseDto {
  groups: FlowGroupResponseDto[];
}
