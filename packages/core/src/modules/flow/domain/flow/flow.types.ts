import type {
  SessionEffort,
  SessionPermissionMode,
} from "@repo/core/modules/session/session.service";

export const FLOW_LEVELS = ["organisation", "project", "personal"] as const;

export type FlowLevel = (typeof FLOW_LEVELS)[number];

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

export type FlowDefaultsInput = {
  [Key in keyof FlowDefaults]?: FlowDefaults[Key] | undefined;
};

export type FlowDocumentEdit =
  | { kind: "describe"; description: string | null }
  | {
      kind: "setDefaults";
      defaults: FlowDefaultsInput;
    }
  | { kind: "addStep"; skill: string }
  | {
      kind: "setStep";
      index: number;
      model: string | null;
      effort: SessionEffort | null;
    }
  | { kind: "removeStep"; index: number }
  | { kind: "setTransition"; index: number; transition: Transition };

export type FlowEdit = FlowDocumentEdit | { kind: "rename"; name: string };

export interface FlowFileRef {
  folder: string;
  name: string;
}

export interface FlowFile {
  name: string;
  definition: FlowDefinition | null;
  problem: string | null;
}

export interface FlowRef {
  level: FlowLevel;
  repoPath: string | null;
  name: string;
}

export interface Flow {
  ref: FlowRef;
  definition: FlowDefinition | null;
  problem: string | null;
}

export interface FlowChoices {
  model: string;
  effort: SessionEffort;
  permissionMode: SessionPermissionMode;
}

export interface SnapshotStep {
  skill: string;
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
