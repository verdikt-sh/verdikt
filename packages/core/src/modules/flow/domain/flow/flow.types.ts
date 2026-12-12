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

export interface SkillStep {
  kind: "skill";
  skill: string;
  args: string | null;
  transition: Transition;
  model: string | null;
  effort: SessionEffort | null;
}

export interface UnknownStep {
  kind: "unknown";
  type: string;
}

export type Step = SkillStep | UnknownStep;

export interface FlowDefaults {
  model: string | null;
  effort: SessionEffort | null;
  permissions: FlowPermission | null;
}

export interface FlowDefinition extends FlowDefaults {
  description: string | null;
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
}

export interface SnapshotStep {
  skill: string;
  args: string | null;
  transition: Transition;
  model: string;
  effort: SessionEffort;
}

export interface FlowSnapshot {
  name: string;
  argument: string;
  steps: SnapshotStep[];
}

export interface StepStart {
  index: number;
  prompt: string;
  model: string;
  effort: SessionEffort;
  instruction: string | null;
}

export interface FlowLaunch {
  flow: FlowSnapshot;
  ref: FlowRef;
  argument: string;
  title: string;
  permissionMode: SessionPermissionMode;
  first: StepStart;
}
