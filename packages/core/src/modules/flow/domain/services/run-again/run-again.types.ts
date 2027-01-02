import type { KeptResults } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type {
  FlowSnapshot,
  ItemValue,
} from "@repo/core/modules/flow/domain/flow/flow.types";

export type AgainReason =
  | "unchanged"
  | "skipped"
  | "changed"
  | "input"
  | "new"
  | "unfinished"
  | "conversation"
  | "after";

export interface AgainRow {
  stepId: string;
  kept: boolean;
  reason: AgainReason;
}

export interface AgainStart {
  kept: StepRunEntity[];
  index: number;
  keptResults: KeptResults | null;
}

export interface ModifiedPlan {
  rows: AgainRow[];
  start: AgainStart | null;
}

export interface AbVariant {
  value: ItemValue;
  label: string;
  ran: boolean;
}

export interface AbTarget {
  stepId: string;
  input: string;
  starts: string[];
  variants: AbVariant[];
}

export interface CheckedVariant {
  value: ItemValue;
  checked: boolean;
}

export interface NextFlowInput {
  next: FlowSnapshot;
  moved?: readonly string[];
}

export interface AbInput extends NextFlowInput {
  from: string;
  variants: readonly CheckedVariant[];
}

export interface AbPlan {
  start: AgainStart;
  snapshot: FlowSnapshot;
}
