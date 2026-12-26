import type { FlowFileExtension } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type { NewFlowLevel } from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  FlowSummaryResponseDto,
  NotReadyInResponseDto,
} from "@repo/core/modules/flow/queries/list-flows/list-flows.response.dto";

export interface FlowChainLinkResponseDto {
  label: string;
  path: string | null;
}

export interface FlowEntryResponseDto extends FlowSummaryResponseDto {
  inputCount: number;
  chain: FlowChainLinkResponseDto[];
  extension: FlowFileExtension;
  notReadyIn: NotReadyInResponseDto[];
}

export interface FlowGroupResponseDto {
  kind: NewFlowLevel;
  repoPath: string | null;
  label: string;
  path: string;
  baseRefMissing: boolean;
  flows: FlowEntryResponseDto[];
}

export interface ListFlowGroupsResponseDto {
  groups: FlowGroupResponseDto[];
}
