import type {
  BroughtScript,
  BroughtToolFile,
} from "@repo/core/modules/flow/domain/flow/brought-script.types";
import type { WrittenFlowLabel } from "@repo/core/modules/flow/domain/flow/flow-label.types";
import type { FlowSnapshotLaunch } from "@repo/core/modules/flow/domain/flow/flow-snapshot-launch.types";
import type { FlowSource } from "@repo/core/modules/flow/domain/flow/flow-source.types";
import type { LaunchTools } from "@repo/core/modules/flow/domain/flow/launch-tools.types";
import type {
  MergeStep,
  SnapshotMergeStep,
} from "@repo/core/modules/flow/domain/flow/merge.types";
import type { OtherLabel } from "@repo/core/modules/flow/domain/flow/other-label.types";
import type { OutsideValues } from "@repo/core/modules/flow/domain/flow/outside-values.types";
import type {
  DefinitionPlaces,
  ProblemPlace,
} from "@repo/core/modules/flow/domain/flow/problem-place.types";
import type {
  FlowStep,
  SnapshotFlowStep,
} from "@repo/core/modules/flow/domain/flow/sub-flow.types";
import type {
  NamedTools,
  SnapshotToolStep,
  ToolStep,
} from "@repo/core/modules/flow/domain/flow/tool-step.types";
import type {
  LaunchTrusts,
  ToolTrust,
} from "@repo/core/modules/flow/domain/flow/tool-trust.types";
import type { UnreadScript } from "@repo/core/modules/flow/domain/flow/unread-script.types";
import type {
  KeepRule,
  VariantStep,
  VariantRules,
} from "@repo/core/modules/flow/domain/flow/variant.types";
import type {
  FlowWorkflowStep,
  SnapshotWorkflowStep,
} from "@repo/core/modules/flow/domain/flow/workflow-step.types";
import type { McpServer } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";
import type { AgentName } from "@repo/core/modules/session/domain/session/agent.catalog";
import type {
  SessionEffort,
  SessionPermissionMode,
} from "@repo/core/modules/session/domain/session/session.types";
import type {
  FrozenSkill,
  SkillVersion,
} from "@repo/core/modules/skill/domain/skill/skill-version.types";
import {
  SKILL_LEVELS,
  type SkillLevel,
} from "@repo/core/modules/skill/domain/skill/skill.types";
import type { FlowLabel, Label } from "@repo/sdk/label";

export type {
  FlowAgainFrom,
  FlowLaunchFrom,
  FlowRepoSource,
  FlowSource,
  FlowTaskRead,
} from "@repo/core/modules/flow/domain/flow/flow-source.types";

export const FLOW_LEVELS = SKILL_LEVELS;

export type FlowLevel = SkillLevel;

export const NEW_FLOW_LEVELS = ["project", "personal"] as const;

export type NewFlowLevel = (typeof NEW_FLOW_LEVELS)[number];

export const TRANSITIONS = ["waits", "goes-on"] as const;

export type Transition = (typeof TRANSITIONS)[number];

export const STEP_SESSIONS = ["new", "reuse", "fork"] as const;

export type StepSession = (typeof STEP_SESSIONS)[number];

export const FLOW_PERMISSIONS = [
  "default",
  "ask",
  "accept-edits",
  "auto",
  "full-access",
] as const;

export type FlowPermission = (typeof FLOW_PERMISSIONS)[number];

export const RUN_STATUSES = [
  "running",
  "suspended",
  "waiting",
  "failed",
  "success",
  "canceled",
  "interrupted",
] as const;

export type RunStatus = (typeof RUN_STATUSES)[number];

export const OVER_RUN_STATUSES = [
  "success",
  "failed",
  "canceled",
] as const satisfies readonly RunStatus[];

export const INPUT_TYPES = [
  "prompt",
  "text",
  "number",
  "choice",
  "path",
  "member",
  "model",
  "date",
  "url",
  "list",
  "switch",
  "file",
  "branch",
  "skill",
] as const;

export type InputType = (typeof INPUT_TYPES)[number];

export interface FlowInput {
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
  suggest: string | null;
  strict: boolean;
  secret: boolean;
}

export const OUTPUT_TYPES = ["url", "text", "file", "summary"] as const;

export type OutputType = (typeof OUTPUT_TYPES)[number];

export interface OutputDeclaration {
  key: string;
  type: OutputType;
  required: boolean;
  secret: boolean;
  refresh: string | null;
  show: boolean;
}

export const FLOW_VERSIONS = [1, 2] as const;

export type FlowVersion = (typeof FLOW_VERSIONS)[number];

export const END_TARGET = "end";

export const OK_ANSWER = "ok";

export const FAILED_ANSWER = "failed";

export const OUTCOME_OUTPUT = "outcome";

export type RouteTarget =
  | { kind: "step"; id: string }
  | { kind: "end" }
  | { kind: "below" };

export interface RouteEdge {
  answer: string;
  to: RouteTarget;
}

export type StepNext =
  | { kind: "jump"; to: RouteTarget }
  | { kind: "table"; edges: RouteEdge[] };

export interface AnswerSource {
  step: string;
  key: string;
}

export interface StepRoute {
  answer: AnswerSource | null;
  next: StepNext;
  max: number | null;
}

export interface DefinedRoute extends StepRoute {
  place: ProblemPlace | null;
}

export const ASK_FIELD_TYPES = ["text", "choice"] as const;

export type AskFieldType = (typeof ASK_FIELD_TYPES)[number];

export interface AskField {
  name: string;
  type: AskFieldType;
  label: string | null;
  required: boolean;
  options: string[];
}

export interface NotifyScript {
  path: string;
  with: Readonly<Record<string, string>>;
  secrets: string[];
}

export interface JudgeSource {
  step: string;
  key: string | null;
}

export const JUDGE_CHOICE_OUTPUT = "choice";

export const JUDGE_REASONS_OUTPUT = "reasons";

export interface SkillStep extends VariantRules {
  kind: "skill";
  id: string | null;
  skill: string;
  args: string | null;
  transition: Transition;
  model: string | null;
  effort: SessionEffort | null;
  session: StepSession;
  foreach: string | null;
  outputs: OutputDeclaration[] | null;
  confirm: boolean;
  mcp: string[];
  tools: string[];
  agent: AgentName | null;
  notify: NotifyScript | null;
  place: ProblemPlace | null;
  route: DefinedRoute | null;
}

export interface ScriptStep extends VariantRules {
  kind: "script";
  id: string | null;
  path: string;
  timeoutMs: number;
  foreach: string | null;
  place: ProblemPlace | null;
  outputs: OutputDeclaration[] | null;
  route: DefinedRoute | null;
  secrets: string[];
  confirm: boolean;
  notify: NotifyScript | null;
}

export interface AskStep {
  kind: "ask";
  id: string | null;
  question: string;
  fields: AskField[];
  notify: NotifyScript | null;
  place: ProblemPlace | null;
  route: DefinedRoute | null;
}

export interface ChooseStep {
  kind: "choose";
  id: string | null;
  variants: string;
  question: string | null;
  judge: JudgeSource | null;
  decides: boolean;
  notify: NotifyScript | null;
  place: ProblemPlace | null;
  route: DefinedRoute | null;
}

export interface UnknownStep {
  kind: "unknown";
  type: string;
  place: ProblemPlace | null;
}

export type Step =
  | SkillStep
  | ScriptStep
  | ToolStep
  | AskStep
  | ChooseStep
  | MergeStep
  | FlowStep
  | FlowWorkflowStep
  | UnknownStep;

export type ScriptPresence = "file" | "link" | "missing" | "other";

export interface FlowDefaults {
  model: string | null;
  effort: SessionEffort | null;
  permissions: FlowPermission | null;
}

export interface FlowDefinition extends FlowDefaults {
  version: FlowVersion;
  keep: KeepRule | null;
  onCheckout: boolean;
  trustTools: { text: string } | null;
  description: string | null;
  title: string | null;
  labels: WrittenFlowLabel[];
  inputs: FlowInput[];
  requires: string[];
  steps: Step[];
  places: DefinitionPlaces;
}

export interface FlowProblem {
  reason: string;
  cause: string | null;
  place: ProblemPlace | null;
  step: number | null;
  files: readonly string[] | null;
}

export interface FlowFile {
  name: string;
  file: string;
  definition: FlowDefinition | null;
  problem: FlowProblem | null;
}

export interface FlowRef {
  level: FlowLevel;
  repoPath: string | null;
  name: string;
}

export interface OfferedFlowRef extends FlowRef {
  level: NewFlowLevel;
}

export interface Flow {
  ref: OfferedFlowRef;
  file: string;
  definition: FlowDefinition | null;
  problem: FlowProblem | null;
  draft: boolean;
}

export interface FlowChoices {
  model: string;
  effort: SessionEffort;
  permissionMode: SessionPermissionMode;
  fastMode: boolean;
}

export interface SnapshotOutput extends Omit<OutputDeclaration, "refresh"> {
  refresh: FrozenScript | null;
}

export interface SnapshotSkillStep {
  kind: "skill";
  id: string;
  skill: string;
  args: string | null;
  transition: Transition;
  model: string;
  effort: SessionEffort;
  session: StepSession;
  foreach: string | null;
  variantStep: VariantStep | null;
  outputs: SnapshotOutput[] | null;
  route: StepRoute | null;
  confirm: boolean;
  notify: SnapshotNotify | null;
  mcp: McpServer[];
  tools: NamedTools[];
  agent: AgentName | null;
}

export interface FrozenScript {
  level: FlowLevel;
  root: string;
  path: string;
  fingerprint: string;
  content: string;
}

export interface SnapshotScriptStep {
  kind: "script";
  id: string;
  script: FrozenScript;
  timeoutMs: number;
  transition: "goes-on";
  foreach: string | null;
  variantStep: VariantStep | null;
  outputs: SnapshotOutput[] | null;
  route: StepRoute | null;
  secrets: string[];
  confirm: boolean;
  notify: SnapshotNotify | null;
}

export interface SnapshotNotify {
  script: FrozenScript;
  with: Readonly<Record<string, string>>;
  secrets: string[];
}

export interface SnapshotAskStep {
  kind: "ask";
  id: string;
  question: string;
  fields: AskField[];
  transition: "goes-on";
  foreach: null;
  outputs: null;
  route: StepRoute | null;
  notify: SnapshotNotify | null;
}

export interface SnapshotChooseStep {
  kind: "choose";
  id: string;
  variants: string;
  question: string | null;
  judge: JudgeSource | null;
  decides: boolean;
  transition: "goes-on";
  foreach: null;
  outputs: null;
  route: StepRoute | null;
  notify: SnapshotNotify | null;
}

export type ItemValue = string | Readonly<Record<string, unknown>>;

export type SnapshotStep =
  | SnapshotSkillStep
  | SnapshotScriptStep
  | SnapshotToolStep
  | SnapshotAskStep
  | SnapshotChooseStep
  | SnapshotMergeStep
  | SnapshotFlowStep
  | SnapshotWorkflowStep;

export interface InputValue {
  name: string;
  value: string;
  type: InputType;
  secret: boolean;
}

export interface FlowSnapshot {
  name: string;
  argument: string;
  argumentSecret: boolean;
  inputs: InputValue[];
  labels: FlowLabel[];
  steps: SnapshotStep[];
  launch: FlowSnapshotLaunch | null;
  skills: string[] | null;
  brought: (BroughtScript | BroughtToolFile)[];
  skillVersions: SkillVersion[];
  toolTrust: ToolTrust | null;
  outside: OutsideValues | null;
}

export interface FlowLaunch {
  flow: FlowSnapshot;
  labels: Label[];
  otherLabels: OtherLabel[];
  ref: FlowRef;
  source: FlowSource | null;
  argument: string;
  title: string;
  taskTitle: string | null;
  permissionMode: SessionPermissionMode;
  onCheckout: boolean;
  requires: string[];
  refused: string | null;
  refusedOutside: boolean;
  launchScript: FrozenScript | null;
  serverScripts: FrozenScript[];
  suggestScripts: FrozenScript[];
  skills: FrozenSkill[];
  unread: UnreadScript[];
  tools: LaunchTools | null;
  trusts: LaunchTrusts;
}

export type { StepStart } from "@repo/core/modules/flow/domain/flow/step-start.types";
export type { StepTarget } from "@repo/core/modules/flow/domain/flow/step-target.types";
