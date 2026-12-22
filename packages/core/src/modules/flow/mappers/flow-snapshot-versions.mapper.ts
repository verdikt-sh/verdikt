import type {
  FlowSnapshot,
  SnapshotAskStep,
  SnapshotChooseStep,
  SnapshotOutput,
  SnapshotScriptStep,
  SnapshotSkillStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FrozenStep } from "@repo/core/modules/flow/domain/flow/sub-flow.types";

type SkillBeforeAgent = Omit<SnapshotSkillStep, "agent">;

type SkillBeforeVariantStep = Omit<SkillBeforeAgent, "variantStep">;

type ScriptBeforeVariantStep = Omit<SnapshotScriptStep, "variantStep">;

type SkillBeforeNotify = Omit<SkillBeforeVariantStep, "notify" | "mcp">;

type ScriptBeforeNotify = Omit<ScriptBeforeVariantStep, "notify">;

type SkillBeforeConfirm = Omit<SkillBeforeNotify, "confirm">;

type ScriptBeforeConfirm = Omit<ScriptBeforeNotify, "confirm">;

type OutputBeforeRefresh = Omit<SnapshotOutput, "refresh" | "show">;

type BeforeRefresh<Step extends { outputs: unknown }> = Omit<
  Step,
  "outputs"
> & {
  outputs: OutputBeforeRefresh[] | null;
};

type SkillStepBeforeSession = Omit<
  BeforeRefresh<SkillBeforeConfirm>,
  "session" | "foreach"
>;

type ScriptStepBeforeForeach = Omit<
  BeforeRefresh<ScriptBeforeConfirm>,
  "foreach"
>;

type LegacyStartStep<Step> = Step extends { variantStep: infer Rules }
  ? Omit<Step, "variantStep"> & { sameStart: Rules }
  : Step;

export type SnapshotV19 = Omit<FlowSnapshot, "argumentSecret">;

export interface SnapshotV18 extends Omit<SnapshotV19, "steps"> {
  steps: FrozenStep[];
}

export interface SnapshotV17 extends Omit<SnapshotV18, "steps"> {
  steps: (Exclude<FrozenStep, SnapshotSkillStep> | SkillBeforeAgent)[];
}

export interface SnapshotV16 extends Omit<SnapshotV18, "steps"> {
  steps: LegacyStartStep<SnapshotV17["steps"][number]>[];
}

export type SnapshotV15 = Omit<SnapshotV16, "skills">;

export interface SnapshotV5 extends Omit<SnapshotV15, "inputs" | "steps"> {
  steps: (
    | Omit<SkillStepBeforeSession, "outputs" | "route">
    | Omit<ScriptStepBeforeForeach, "outputs" | "route" | "secrets">
  )[];
}

export interface SnapshotV6 extends Omit<SnapshotV15, "steps"> {
  steps: (
    | Omit<SkillStepBeforeSession, "route">
    | Omit<ScriptStepBeforeForeach, "route" | "secrets">
  )[];
}

export interface SnapshotV7 extends Omit<SnapshotV15, "steps"> {
  steps: (SkillStepBeforeSession | Omit<ScriptStepBeforeForeach, "secrets">)[];
}

export interface SnapshotV8 extends Omit<SnapshotV15, "steps"> {
  steps: (SkillStepBeforeSession | ScriptStepBeforeForeach)[];
}

export interface SnapshotV9 extends Omit<SnapshotV15, "steps"> {
  steps: (
    | Omit<BeforeRefresh<SkillBeforeConfirm>, "foreach">
    | ScriptStepBeforeForeach
  )[];
}

export interface SnapshotV10 extends Omit<SnapshotV15, "steps"> {
  steps: (
    | BeforeRefresh<SkillBeforeConfirm>
    | BeforeRefresh<ScriptBeforeConfirm>
  )[];
}

export interface SnapshotV11 extends Omit<SnapshotV15, "steps"> {
  steps: (SkillBeforeConfirm | ScriptBeforeConfirm)[];
}

type SkillBeforeMcp = Omit<SkillBeforeVariantStep, "mcp">;

type SettledStep =
  | SnapshotAskStep
  | SnapshotChooseStep
  | ScriptBeforeVariantStep;

export interface SnapshotV13 extends Omit<SnapshotV15, "steps"> {
  steps: (SettledStep | SkillBeforeMcp)[];
}

export interface SnapshotV14 extends Omit<SnapshotV15, "steps"> {
  steps: (SettledStep | SkillBeforeVariantStep)[];
}

export interface SnapshotV12 extends Omit<SnapshotV15, "steps"> {
  steps: (
    | SkillBeforeNotify
    | ScriptBeforeNotify
    | Omit<SnapshotAskStep, "notify">
  )[];
}
