import type {
  NewFlowLevel,
  InputType,
  ItemValue,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LaunchAsk } from "@repo/core/modules/flow/domain/flow/launch-ask.types";
import type { Budget } from "@repo/core/modules/flow/domain/flow/variant.types";
import type { FlowLabelValue } from "@repo/sdk/label";

export interface ListedItemResponseDto {
  value: ItemValue;
  label: string;
  budget: Budget | null;
}

export interface FlowInputResponseDto {
  name: string;
  types: InputType[];
  required: boolean;
  default: string | null;
  label: string | null;
  description: string | null;
  options: string[];
  many: boolean;
  min: number | null;
  max: number | null;
  suggests: boolean;
  strict: boolean;
  secret: boolean;
  items: ListedItemResponseDto[] | null;
  budget: Budget | null;
}

export interface FlowLabelResponseDto {
  key: string;
  value: FlowLabelValue;
}

export interface NotReadyInResponseDto {
  repo: string;
  repoPath: string;
  problem: string;
}

export interface FlowSummaryResponseDto {
  id: string;
  token: string;
  name: string;
  description: string | null;
  level: NewFlowLevel;
  repoPath: string | null;
  stepCount: number;
  launchAsk: LaunchAsk;
  inputs: FlowInputResponseDto[];
  labels: FlowLabelResponseDto[];
  onCheckout: boolean;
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
