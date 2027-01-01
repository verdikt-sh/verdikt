import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type {
  AttemptExit,
  KeptItem,
  StepOutput,
  StepOutputs,
} from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.types";
import type { Answerer } from "@repo/core/modules/flow/domain/flow/answerer.types";
import type {
  FlowRef,
  FlowSnapshot,
  FlowSource,
  ItemValue,
  RunStatus,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  ChosenVersion,
  MergeReport,
} from "@repo/core/modules/flow/domain/flow/merge.types";
import type {
  LanesToMake,
  LaneToMake,
  VariantStep,
  VariantPlace,
} from "@repo/core/modules/flow/domain/flow/variant.types";
import type { WorkflowResume } from "@repo/core/modules/flow/domain/flow/workflow-step.types";
import type { Label } from "@repo/sdk/label";

export interface RunParent {
  runId: string;
  seq: number;
}

export interface FlowRunProps {
  taskId: string;
  key: string | null;
  parent: RunParent | null;
  ref: FlowRef;
  source: FlowSource | null;
  snapshot: FlowSnapshot;
  status: RunStatus;
  steps: StepRunEntity[];
  kept: KeptResults | null;
  startedAt: Date;
  endedAt: Date | null;
  pausedAt: Date | null;
  version: number;
}

export interface KeptResults {
  stepId: string;
  items: readonly KeptItem[];
}

export interface StartAgainInput extends Omit<StartFlowRunInput, "parent"> {
  kept: readonly StepRunEntity[];
  keptResults: KeptResults | null;
  index: number;
  labels: readonly Label[];
}

export type VariantRequest =
  | {
      kind: "starting";
      seq: number;
      variantStep: VariantStep;
      places: VariantPlace[];
    }
  | {
      kind: "setting-aside";
      seq: number;
      variantStep: VariantStep;
      start: string | null;
      place: VariantPlace;
      playedAt: number;
      places: VariantPlace[];
    }
  | {
      kind: "setting-aside-lanes";
      seq: number;
      variantStep: VariantStep;
      start: string | null;
      lanes: LaneToSetAside[];
      places: VariantPlace[];
    }
  | {
      kind: "keeping";
      seq: number;
      variantStep: VariantStep;
      start: string | null;
      winner: VariantPlace | null;
      keptResult: boolean;
      places: VariantPlace[];
      laneSeqs: number[];
    }
  | {
      kind: "merging";
      seq: number;
      variantStep: VariantStep;
      start: string | null;
      lanes: LaneToMerge[];
      laneSeqs: number[];
      attempt: string | null;
      places: VariantPlace[];
    }
  | {
      kind: "checking";
      seq: number;
      variantStep: VariantStep;
      start: string | null;
      lanes: LaneToMerge[];
      laneSeqs: number[];
      attempt: string | null;
      places: VariantPlace[];
      report: MergeReport;
      lane: string;
      leaves: boolean;
    };

export interface LaneToSetAside {
  seq: number;
  place: VariantPlace;
  failed: boolean;
}

export interface LaneToRemake extends LaneToMake {
  seq: number;
  attempt: number;
}

export interface LaneWithWorktree {
  seq: number;
  attempt: number;
  sessionId: string | null;
}

export interface LanesToRemake extends LanesToMake {
  lanes: readonly LaneToRemake[];
}

export interface LaneToMerge {
  place: VariantPlace;
  merges: boolean;
}

export interface StartFlowRunInput {
  id: string;
  taskId: string;
  key?: string | null;
  sessionId: string | null;
  ref: FlowRef;
  source: FlowSource | null;
  snapshot: FlowSnapshot;
  parent: RunParent | null;
  at: Date;
}

export interface AdvanceInput {
  fromSeq: number;
  nextSessionId: string | null;
  at: Date;
}

export type ScriptEndStatus = "success" | "failed" | "error";

export interface StepFailInput {
  seq: number;
  reason: string;
  at: Date;
}

export interface ScriptEndInput {
  seq: number;
  status: ScriptEndStatus;
  failure?: string | null;
  nextSessionId: string | null;
  outputs: StepOutputs;
  at: Date;
}

export interface ChildEndInput {
  seq: number;
  status: "success" | "failed";
  failure?: string | null;
  nextSessionId: string | null;
  outputs: StepOutputs;
  at: Date;
}

export type OutputsByStep = Record<string, { outputs: StepOutputs }>;

export interface BudgetReachedInput {
  seq: number;
  nextSessionId: string | null;
  at: Date;
}

export type ScriptEnd =
  | { kind: "ignored" }
  | { kind: "held" }
  | { kind: "over"; status: RunStatus }
  | { kind: "next"; step: StepRunEntity };

export interface OneMoreRoundInput {
  seq: number;
  nextSessionId: string | null;
  at: Date;
}

export type GoneOn =
  | { kind: "held" }
  | { kind: "over"; status: RunStatus }
  | { kind: "next"; step: StepRunEntity };

export interface GoOnInput {
  current: StepRunEntity;
  status: "success" | "failed";
  beyondLimit?: boolean;
  nextSessionId: string | null;
  at: Date;
}

export interface VariantAnswerInput<Outcome> {
  seq: number;
  outcome: Outcome;
  nextSessionId: string | null;
  laneSessionIds?: readonly string[];
  at: Date;
}

export type VariantAnswered =
  | GoneOn
  | { kind: "ignored" }
  | { kind: "lanes"; steps: StepRunEntity[] };

export interface ReplyEndInput {
  seq: number;
  marker: boolean;
  at: Date;
}

export interface LeaveLaneOutInput {
  seq: number;
  lane: string;
  at: Date;
}

export interface ChooseVersionInput {
  seq: number;
  lane: string;
  path: string;
  version: ChosenVersion;
}

export interface WorkStartInput {
  seq: number;
  at: Date;
}

export interface StepStartInput {
  index: number;
  sessionId: string | null;
  args?: string | null;
  at: Date;
}

export type SkipPlace =
  | "step"
  | "variant"
  | "last-variant"
  | "ended-variant"
  | "stopped-play";

export interface SessionExitInput {
  sessionId: string;
  exit: AttemptExit;
  at: Date;
}

export interface SkipInput {
  seq: number;
  to?: string | null;
  nextSessionId: string | null;
  at: Date;
}

export interface RestartInput {
  index: number;
  args: string | null;
  workflowRun?: WorkflowResume | null;
  nextSessionId: string | null;
  at: Date;
}

export interface ResumeInput {
  nextSessionId: string | null;
  at: Date;
}

export interface FinishInput {
  current: StepRunEntity;
  status: "success" | "failed" | "canceled";
  at: Date;
}

export interface AnswerInput {
  seq: number;
  answer: string;
  fields: Readonly<Record<string, string>>;
  answerer: Answerer;
  nextSessionId: string | null;
  at: Date;
}

export type Answered = GoneOn | { kind: "ignored" };

export interface ApproveInput {
  seq: number;
  sessionId: string | null;
  answerer: Answerer;
  at: Date;
}

export interface RejectInput {
  seq: number;
  answerer: Answerer;
  at: Date;
}

export interface OutputInput {
  seq: number;
  output: StepOutput;
  at: Date;
}

export interface EnterInput extends OutputInput {
  nextSessionId: string | null;
}

export type Entered =
  | { kind: "ignored" }
  | { kind: "recorded" }
  | { kind: "over"; status: RunStatus }
  | { kind: "next"; step: StepRunEntity };

export interface RerunInput {
  seq: number;
  sessionId: string | null;
  laneSessionIds?: readonly string[];
  at: Date;
}

export interface MarkInput {
  step: StepRunEntity;
  status: RunStatus;
  at: Date;
}

export interface ListedVariant {
  value: ItemValue;
  place: VariantPlace | null;
  played: StepRunEntity | null;
}

export interface VariantList {
  kept: string | null;
  variants: ListedVariant[];
}
