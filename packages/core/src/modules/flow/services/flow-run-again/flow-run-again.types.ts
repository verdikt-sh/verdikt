import type {
  FlowAgainFrom,
  FlowLaunch,
  FlowLevel,
  FlowSource,
  ItemValue,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  AbTarget,
  AgainRow,
  CheckedVariant,
} from "@repo/core/modules/flow/domain/services/run-again/run-again.types";
import type { FlowSourceResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import type { RunCodeView } from "@repo/core/modules/flow/services/flow-run-code/flow-run-code.types";
import type { ExpandInput } from "@repo/core/modules/flow/services/flow-start-check/flow-start.types";

export interface RunAgainTarget {
  runId: string;
  from: FlowAgainFrom;
}

export interface RunAgainPreview {
  runId: string;
  from: FlowAgainFrom | null;
}

export interface AbAgain {
  from: string;
  goal: string;
  variants: readonly CheckedVariant[];
}

export interface RunAgainInput extends RunAgainTarget {
  ab: AbAgain | null;
}

export interface FlowStartAsked extends Omit<ExpandInput, "repoId"> {
  repoId: string | null;
}

export type FlowStartTarget = FlowStartAsked | RunAgainInput;

export interface AbAgainView extends AbTarget {
  goal: string;
}

export interface RunAgainView {
  runId: string;
  taskId: string;
  flowId: string;
  flowName: string;
  number: number;
  from: FlowAgainFrom;
  level: FlowLevel;
  source: FlowSourceResponseDto | null;
  commitBefore: string | null;
  commitAfter: string | null;
  refused: string | null;
  rows: AgainRow[];
  flowGone: boolean;
  unchanged: boolean;
  changed: boolean;
  inWorktree: boolean;
  code: RunCodeView | null;
  ab: AbAgainView | null;
}

export interface AgainExpand {
  from: FlowAgainFrom;
  goal: string | null;
}

export interface BrokenFlow {
  source: FlowSource | null;
  refusal: string;
}

export interface AgainPreviewed {
  launch: FlowLaunch | null;
  broken: BrokenFlow | null;
  from: FlowAgainFrom;
}

export interface AgainLaunch {
  withoutTools: readonly string[];
  askToolsOf: readonly string[];
  launch: FlowLaunch | null;
  ab: AbAgain | null;
}

export type { CheckedVariant, ItemValue };
