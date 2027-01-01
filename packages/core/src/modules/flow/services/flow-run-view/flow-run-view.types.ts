import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  RouteStop,
  StepStatus,
} from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
import type { AnswererKind } from "@repo/core/modules/flow/domain/flow/answerer.types";
import type {
  AskField,
  FlowLevel,
  FrozenScript,
  OutputType,
  RunStatus,
  SnapshotStep,
  StepSession,
  StepTarget,
  Transition,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  LaneMerge,
  MergeFailure,
  MergePhase,
  UnresolvedConflict,
} from "@repo/core/modules/flow/domain/flow/merge.types";
import type {
  Budget,
  StepWorkspace,
} from "@repo/core/modules/flow/domain/flow/variant.types";
import type { ShownInput } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.types";
import type {
  RuledOut,
  VariantKind,
} from "@repo/core/modules/flow/domain/services/step-choice/step-choice.domain-service";
import type { FlowSourceResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import type {
  RunLanes,
  RunLaneView,
} from "@repo/core/modules/flow/services/flow-run-lane-view/flow-run-lane-view.service";
import type {
  AgentName,
  SessionPermissionMode,
} from "@repo/core/modules/session/session.service";
import type { SkillVersion } from "@repo/core/modules/skill/skill.service";

export interface FlowCostStep {
  runId: string;
  seq: number;
  attempt: number;
  flow: string;
  flowPersonal: boolean;
  name: string;
  skill: string | null;
  skillPersonal: boolean;
}

export interface SessionPlayView {
  flowName: string;
  flowPersonal: boolean;
  skill: string | null;
  skillPersonal: boolean;
  done: boolean;
  next: StepTarget | null;
}

export interface FlowRunSkillStepView {
  kind: "skill";
  id: string;
  skill: string;
  version: SkillVersion | null;
  args: string | null;
  prompt: string;
  transition: Transition;
  status: StepStatus;
  round: number;
}

export interface FlowRunWorkflowStepView {
  kind: "workflow";
  workflow: string;
  args: string | null;
  prompt: string;
  transition: "goes-on";
  status: StepStatus;
  round: number;
}

export interface FlowRunScriptStepView {
  kind: "script";
  id: string;
  path: string;
  transition: "goes-on";
  outputs: Record<string, string>;
  status: StepStatus;
  round: number;
}

export interface FlowRunToolStepView {
  kind: "tool";
  id: string;
  tool: string;
  with: Record<string, string> | null;
  arguments: string[] | null;
  confirm: boolean;
  transition: "goes-on";
  outputs: Record<string, string>;
  status: StepStatus;
  round: number;
}

export interface FlowRunAskStepView {
  kind: "ask";
  id: string;
  question: string;
  transition: "goes-on";
  status: StepStatus;
  round: number;
}

export interface FlowRunChooseStepView {
  kind: "choose";
  id: string;
  question: string | null;
  variants: string;
  transition: "goes-on";
  status: StepStatus;
  round: number;
}

export interface FlowRunMergeStepView {
  kind: "merge";
  id: string;
  transition: "goes-on";
  status: StepStatus;
  round: number;
}

export interface FlowRunFlowStepView {
  kind: "flow";
  id: string;
  flow: string;
  foreach: boolean;
  transition: "goes-on";
  outputs: Record<string, string>;
  status: StepStatus;
  round: number;
}

export type FlowRunStepView =
  | FlowRunSkillStepView
  | FlowRunWorkflowStepView
  | FlowRunScriptStepView
  | FlowRunToolStepView
  | FlowRunAskStepView
  | FlowRunChooseStepView
  | FlowRunMergeStepView
  | FlowRunFlowStepView;

export interface NotifyView {
  script: string;
  failed: boolean;
}

export interface AskSuspensionView {
  kind: "ask";
  question: string;
  fields: AskField[];
  buttons: string[];
  continues: boolean;
  notify: NotifyView | null;
}

export interface ApprovalSuspensionView {
  kind: "approval";
  payload: string;
  notify: NotifyView | null;
}

export interface VariantView {
  label: string;
  kind: VariantKind;
  agent: AgentName | null;
  flow: string | null;
  stepCount: number | null;
  durationMs: number | null;
  rank: number | null;
  score: number | null;
  why: string[];
  dir: string | null;
  ruledOut: RuledOut | null;
}

export interface ChoiceSuspensionView {
  kind: "choice";
  question: string | null;
  variants: VariantView[];
  suggested: string | null;
  reasons: string[];
  variantStep: boolean;
  notify: NotifyView | null;
}

export type SuspensionView =
  | AskSuspensionView
  | ApprovalSuspensionView
  | ChoiceSuspensionView;

export interface OpenAskView {
  askId: string;
  question: string;
}

export interface RecordedAnswerView {
  kind: AnswererKind;
  by: string | null;
  via: string | null;
  note: string | null;
  script: string | null;
  choice: string | null;
  at: Date;
}

export interface RunStanding {
  taskId: string;
  flowName: string;
  waitsForPerson: boolean;
  hasOpenLanes: boolean;
  permissionMode: SessionPermissionMode | null;
}

export interface FlowRunView {
  runId: string;
  status: RunStatus;
  flowName: string;
  source: FlowSourceResponseDto | null;
  steps: FlowRunStepView[];
  seq: number;
  stepIndex: number;
  round: number;
  missing: string[];
  stop: RouteStop | null;
  paused: boolean;
  conflict: UnresolvedConflict | null;
  suspension: SuspensionView | null;
  answer: RecordedAnswerView | null;
  done: boolean;
  upcoming: number | null;
  next: StepTarget | null;
  parent: RunParentView | null;
  continues: boolean;
  skipTo: SkipTargetView[] | null;
  reruns: string[];
}

export interface SkipTargetView {
  to: string;
  does: string | null;
  stepIndex: number | null;
  answers: string[];
}

export interface RunParentView {
  runId: string;
  seq: number;
  flowName: string;
  stepId: string;
  stepIndex: number;
  stepCount: number;
}

export interface TaskRunItemView {
  index: number;
  count: number;
  label: string;
}

export interface RunVariantView {
  label: string;
  rank: number;
  status: RunStatus | null;
  kept: "kept" | "not-kept" | null;
  skill: string | null;
  model: string | null;
  dir: string | null;
  documents: string | null;
  seq: number | null;
  budget: Budget | null;
  budgetReached: boolean;
  failure: string | null;
  worktree: string | null;
}

export interface VariantFolderView {
  dir: string;
  kept: RunVariantView["kept"];
  over: boolean;
}

export interface SubStepView {
  seq: number;
  stepId: string;
  round: number;
  looped: boolean;
  status: RunStatus;
  target: StepTarget;
  earlierSessionIds: string[];
  item: TaskRunItemView | null;
  kept: boolean;
  variants: RunVariantView[] | null;
  keepFailure: string | null;
  lane: RunLaneView | null;
  workspace: StepWorkspace;
  merge: RunMergeView | null;
  join: StepJoin | null;
  resolving: StepAgentView | null;
  agent: AgentName | null;
  workflow: string | null;
}

export interface StepAgentView {
  does: string;
  model: string;
  effort: string;
}

export type StepJoin = "winner" | "all";

export interface RunMergeView {
  phase: MergePhase;
  lanes: LaneMerge[];
  next: { id: string; does: string } | null;
  failure: MergeFailure | null;
  resolve: {
    agent: AgentName | null;
    model: string;
    effort: string;
    always: boolean;
  };
  agent: MergeAgentView | null;
}

export interface MergeAgentView {
  seq: number;
  sessionId: string | null;
  review: boolean;
  paths: string[];
  hunks: number;
}

export interface SubFlowView {
  runId: string;
  flowName: string;
  status: RunStatus;
  stop: RouteStop | null;
  paused: boolean;
  stepIndex: number;
  stepCount: number;
  steps: SubStepView[];
}

export interface TaskRunStepView extends SubStepView {
  sub: SubFlowView | null;
}

export interface StepOutputView {
  key: string;
  value: string;
  type: OutputType;
  refresh: string | null;
  show: boolean;
}

export interface TaskOutputView extends StepOutputView {
  seq: number;
  stepId: string;
  stepIndex: number;
}

export interface OutputRefresher {
  taskId: string;
  script: FrozenScript;
  value: string;
}

export interface TaskRunView {
  taskId: string;
  runId: string;
  flowName: string;
  number: number;
  keptFrom: number | null;
  numbered: boolean;
  level: FlowLevel;
  status: RunStatus;
  stop: RouteStop | null;
  paused: boolean;
  currentSeq: number | null;
  stepIndex: number;
  stepCount: number;
  steps: TaskRunStepView[];
  outputs: TaskOutputView[];
  agent: AgentName;
}

export interface StepRunView extends SubStepView {
  outputs: StepOutputView[];
  answer: string | null;
  startedAt: string;
  endedAt: string | null;
  attempts: StepAttemptView[];
}

export interface StepAttemptView {
  attempt: number;
  sessionId: string | null;
  status: RunStatus | null;
  failure: string | null;
  exitCode: number | null;
  signal: string | null;
  startedAt: string;
  endedAt: string | null;
}

export interface StepEdgeView {
  answer: string | null;
  to: string | null;
  taken: boolean;
}

export interface StepWithRunsView {
  id: string;
  kind: SnapshotStep["kind"];
  does: string;
  next: StepEdgeView[];
  status: StepStatus;
  session: StepSession | null;
  max: number | null;
  stepRuns: StepRunView[];
  agent: AgentName | null;
}

export interface StepsOfRunView {
  startedAt: string;
  source: FlowSourceResponseDto | null;
  inputs: ShownInput[];
  steps: StepWithRunsView[];
}

export interface RunningStep {
  runId: string;
  taskId: string;
  seq: number;
}

export interface FlowStepOf {
  flow: string;
  level: FlowLevel;
  run: string;
  step: number;
  steps: number;
  skill: string;
  callsSkill: boolean;
}

export interface FlowRunStepRead {
  run: FlowRunView;
  seq: number;
  taskId: string;
}

export interface RunStepInput {
  runId: string;
  seq: number;
}

export interface AwaitsScriptInput extends RunStepInput {
  begun: number | null;
}

export interface StepPlayPlace {
  taskId: string;
  lane: boolean;
}

export type PlayedStep = RunStepInput | { sessionId: string };

export type LanedRun = { run: FlowRunAggregate; lanes: RunLanes };

export interface NodeInput {
  runs: readonly FlowRunAggregate[];
  children: readonly FlowRunAggregate[];
  lanes?: RunLanes;
}

export interface OfInput {
  seq: number;
  parent: FlowRunAggregate | null;
}
