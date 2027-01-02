import type { Answerer } from "@repo/core/modules/flow/domain/flow/answerer.types";
import type {
  ItemValue,
  RunStatus,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  LaneMergeOutcome,
  MergeReport,
} from "@repo/core/modules/flow/domain/flow/merge.types";
import type { WorkflowResume } from "@repo/core/modules/flow/domain/flow/workflow-step.types";

export type StepOutputs = Readonly<Record<string, string>>;

export interface StepOutput {
  key: string;
  value: string;
}

export interface RecordedAnswer extends Answerer {
  at: Date;
}

export interface StepItem {
  index: number;
  value: ItemValue;
}

export interface KeptItem {
  index: number;
  value: ItemValue;
  from: string;
  outputs: StepOutputs;
  startedAt: Date;
  endedAt: Date;
}

export interface AttemptExit {
  code: number | null;
  signal: string | null;
}

export interface EarlierAttempt {
  attempt: number;
  sessionId: string | null;
  status: RunStatus | null;
  failure: string | null;
  exit: AttemptExit | null;
  startedAt: Date;
  endedAt: Date | null;
}

export interface StepRunProps {
  seq: number;
  stepId: string;
  round: number;
  parentSeq: number | null;
  items: readonly ItemValue[] | null;
  item: StepItem | null;
  args: string | null;
  sessionId: string | null;
  status: RunStatus;
  outputs: StepOutputs;
  answer: RecordedAnswer | null;
  notifyFailedAt: Date | null;
  workflowRun: WorkflowResume | null;
  attempt: number;
  earlier: readonly EarlierAttempt[];
  exit: AttemptExit | null;
  startedAt: Date;
  endedAt: Date | null;
  skippedAt: Date | null;
  skippedTo: string | null;
  replaces: boolean | null;
  keptFrom: string | null;
  budgetReachedAt: Date | null;
  failure: string | null;
  startCommit: string | null;
  merge: MergeReport | null;
  mergeReopened: number;
}

export interface StartStepRunInput {
  runId: string;
  seq: number;
  stepId: string;
  round: number;
  sessionId: string | null;
  args: string | null;
  at: Date;
}

export interface StartPlayInput extends StartStepRunInput {
  items: readonly ItemValue[] | null;
  suspended: boolean;
  replaces: boolean;
}

export interface ItemRunInput {
  runId: string;
  index: number;
  sessionId: string | null;
  kept: KeptItem | null;
  at: Date;
}

export interface ResolveRunInput {
  runId: string;
  seq: number;
  sessionId: string | null;
  lane: LaneMergeOutcome | null;
  at: Date;
}
