import type { AgentName } from "@repo/core/modules/session/domain/session/agent.catalog";
import type { SessionEffort } from "@repo/core/modules/session/domain/session/session.types";
import { z } from "zod";

export const KEEP_RULES = ["artifacts", "none"] as const;

export type KeepRule = (typeof KEEP_RULES)[number];

export interface Budget {
  minutes: number | null;
  tokens: number | null;
}

function limitOf(key: "minutes" | "tokens") {
  return z
    .number(`budget: ${key}: is a number`)
    .int(`budget: ${key}: is a whole number`)
    .positive(`budget: ${key}: is above 0`)
    .nullable()
    .default(null);
}

export const budgetSchema: z.ZodType<Budget> = z
  .strictObject(
    { minutes: limitOf("minutes"), tokens: limitOf("tokens") },
    "budget: holds minutes:, tokens: or both",
  )
  .refine(
    ({ minutes, tokens }) => minutes !== null || tokens !== null,
    "budget: holds minutes:, tokens: or both",
  );

export const STEP_WORKSPACES = ["shared", "own"] as const;

export type StepWorkspace = (typeof STEP_WORKSPACES)[number];

export interface VariantRules {
  keep: KeepRule | null;
  state: string[];
  budget: Budget | null;
  workspace: StepWorkspace;
}

export interface VariantStep {
  keep: KeepRule;
  state: string[];
  budget: Budget | null;
  workspace: StepWorkspace;
}

export interface ItemOverride {
  agent: AgentName | null;
  skill: string | null;
  model: string | null;
  effort: SessionEffort | null;
  args: string | null;
  budget: Budget | null;
}

export interface VariantPlace {
  key: string;
  stepId: string;
  folder: string;
  label: string;
  slug: string;
}

export interface VariantView {
  label: string;
  status: string;
  budgetReached: boolean;
  dir: string;
  outputs: Readonly<Record<string, string>>;
}

export interface StepVariants {
  dir: string;
  variants: VariantView[];
}

export type VariantValues = Readonly<Record<string, StepVariants>>;

export interface LaneFailure {
  index: number;
  reason: string;
}

export interface LaneToMake {
  index: number;
  place: VariantPlace;
}

export interface LanesToMake {
  runId: string;
  taskId: string;
  seq: number;
  variantStep: VariantStep;
  start: string;
  lanes: readonly LaneToMake[];
}

export type VariantsReady =
  | { kind: "start"; commit: string }
  | { kind: "lanes"; commit: string; failed: LaneFailure[] }
  | { kind: "shared" }
  | { kind: "failed"; reason: string };

export type VariantSetAside =
  | { kind: "set-aside" }
  | { kind: "failed"; reason: string };

export type VariantKept =
  | { kind: "kept" }
  | { kind: "conflict"; paths: string[] }
  | { kind: "failed"; reason: string };
