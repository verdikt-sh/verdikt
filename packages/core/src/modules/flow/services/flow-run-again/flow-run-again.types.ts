import type {
  FlowAgainFrom,
  FlowChoices,
  FlowLaunch,
  FlowLaunchFrom,
  FlowLevel,
  FlowSource,
  ItemValue,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { OtherLabel } from "@repo/core/modules/flow/domain/flow/other-label.types";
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

export interface FlowStartAsked extends Omit<
  ExpandInput,
  "repoId" | "ranWith"
> {
  repoId: string | null;
}

export type FlowStartTarget = FlowStartAsked | RunAgainInput;

export interface AbAgainView extends AbTarget {
  goal: string;
}

export interface AgainInNewTask {
  repoId: string;
  prompt: string;
  inputs: Record<string, string> | null;
  from: FlowLaunchFrom;
  choices: FlowChoices;
  stepsAgent: string | null;
  agents: string[];
  onCheckout: boolean;
  secrets: string[];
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
  otherLabels: OtherLabel[];
  newTask: AgainInNewTask;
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
  input: ExpandInput;
}

export interface AgainLaunch {
  withoutTools: readonly string[];
  askToolsOf: readonly string[];
  launch: FlowLaunch | null;
  ab: AbAgain | null;
}

export type { CheckedVariant, ItemValue };
