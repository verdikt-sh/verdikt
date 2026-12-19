import type {
  SessionEffort,
  SessionPermissionMode,
} from "@repo/core/modules/session/domain/session/session.types";
import {
  SKILL_LEVELS,
  type SkillLevel,
} from "@repo/core/modules/skill/domain/skill/skill.types";

export const FLOW_LEVELS = SKILL_LEVELS;

export type FlowLevel = SkillLevel;

export const TRANSITIONS = ["waits", "goes-on"] as const;

export type Transition = (typeof TRANSITIONS)[number];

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

export const FLOW_EVENT_TYPES = [
  "step-start",
  "step-output",
  "step-result",
  "suspended",
  "resumed",
  "finish",
] as const;

export type FlowEventType = (typeof FLOW_EVENT_TYPES)[number];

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
}

export interface SkillStep {
  kind: "skill";
  id: string | null;
  skill: string;
  args: string | null;
  transition: Transition;
  model: string | null;
  effort: SessionEffort | null;
  outputs: OutputDeclaration[] | null;
}

export interface ScriptStep {
  kind: "script";
  id: string | null;
  path: string;
  timeoutMs: number;
  place: ProblemPlace | null;
  outputs: OutputDeclaration[] | null;
}

export interface UnknownStep {
  kind: "unknown";
  type: string;
}

export type Step = SkillStep | ScriptStep | UnknownStep;

export type ScriptPresence = "file" | "link" | "missing" | "other";

export interface FlowDefaults {
  model: string | null;
  effort: SessionEffort | null;
  permissions: FlowPermission | null;
}

export interface FlowDefinition extends FlowDefaults {
  description: string | null;
  inputs: FlowInput[];
  requires: string[];
  steps: Step[];
}

export interface SourceMark {
  start: number;
  end: number;
}

export interface SourceLine {
  number: number;
  text: string;
  mark: SourceMark | null;
}

export interface ProblemPlace {
  line: number;
  column: number | null;
  excerpt: SourceLine[];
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

export interface Flow {
  ref: FlowRef;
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

export interface SnapshotSkillStep {
  kind: "skill";
  id: string;
  skill: string;
  args: string | null;
  transition: Transition;
  model: string;
  effort: SessionEffort;
  outputs: OutputDeclaration[] | null;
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
  outputs: OutputDeclaration[] | null;
}

export type SnapshotStep = SnapshotSkillStep | SnapshotScriptStep;

export interface FlowSnapshotLaunch {
  permissionMode: SessionPermissionMode;
  fastMode: boolean;
}

export interface InputValue {
  name: string;
  value: string;
  type: InputType;
  secret: boolean;
}

export interface FlowSnapshot {
  name: string;
  argument: string;
  inputs: InputValue[];
  steps: SnapshotStep[];
  launch: FlowSnapshotLaunch | null;
}

export interface StepStart {
  index: number;
  prompt: string;
  model: string;
  effort: SessionEffort;
  instruction: string | null;
}

export interface FlowAtBase {
  kind: "base";
  ref: string;
  commit: string;
}

export interface FlowInWorkingTree {
  kind: "working-tree";
}

export type FlowSource = FlowAtBase | FlowInWorkingTree;

export interface FlowOrigin {
  source: FlowSource | null;
  dir: string;
}

export interface FlowLaunch {
  flow: FlowSnapshot;
  ref: FlowRef;
  source: FlowSource | null;
  argument: string;
  title: string;
  permissionMode: SessionPermissionMode;
  requires: string[];
  first: StepStart | null;
  refused: string | null;
}

export type StepTarget =
  | { kind: "session"; sessionId: string }
  | { kind: "step"; runId: string; seq: number };
