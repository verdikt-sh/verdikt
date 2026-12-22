import type {
  FlowEventContent,
  FlowEventKey,
} from "@repo/core/modules/flow/domain/flow-run/flow-event/flow-event.vo";
import type {
  KeptItem,
  StepOutput,
  StepOutputs,
  StepRunEntity,
} from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type {
  Answerer,
  FlowRef,
  FlowSnapshot,
  FlowSource,
  ItemValue,
  RunStatus,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  VariantStep,
  VariantPlace,
} from "@repo/core/modules/flow/domain/flow/variant.types";

export interface FlowRunProps {
  taskId: string;
  key: string | null;
  ref: FlowRef;
  source: FlowSource | null;
  snapshot: FlowSnapshot;
  status: RunStatus;
  steps: StepRunEntity[];
  kept: KeptResults | null;
  startedAt: Date;
  endedAt: Date | null;
  pausedAt: Date | null;
}

export interface KeptResults {
  stepId: string;
  items: readonly KeptItem[];
}

export interface StartAgainInput extends StartFlowRunInput {
  kept: readonly StepRunEntity[];
  keptResults: KeptResults | null;
  index: number;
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
    };

export interface StartFlowRunInput {
  id: string;
  taskId: string;
  key?: string | null;
  sessionId: string | null;
  ref: FlowRef;
  source: FlowSource | null;
  snapshot: FlowSnapshot;
  at: Date;
}

export interface AdvanceInput {
  fromSeq: number;
  nextSessionId: string | null;
  at: Date;
}

export type ScriptEndStatus = "success" | "failed" | "error";

export interface ScriptEndInput {
  seq: number;
  status: ScriptEndStatus;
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
  setAside?: boolean;
  nextSessionId: string | null;
  at: Date;
}

export interface VariantAnswerInput<Outcome> {
  seq: number;
  outcome: Outcome;
  nextSessionId: string | null;
  at: Date;
}

export type VariantAnswered = GoneOn | { kind: "ignored" };

export interface ReplyEndInput {
  seq: number;
  marker: boolean;
  at: Date;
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

export interface SkipInput {
  seq: number;
  nextSessionId: string | null;
  at: Date;
}

export interface RestartInput {
  index: number;
  args: string | null;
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

export interface RecordInput {
  content: FlowEventContent;
  seq: number | null;
  at: Date;
}

export interface TakenBackStep {
  seq: number;
  events: readonly FlowEventKey[];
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
