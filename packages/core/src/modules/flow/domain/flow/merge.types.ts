import type {
  DefinedRoute,
  StepRoute,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { ProblemPlace } from "@repo/core/modules/flow/domain/flow/problem-place.types";
import type { VariantPlace } from "@repo/core/modules/flow/domain/flow/variant.types";
import type { SessionEffort } from "@repo/core/modules/session/domain/session/session.types";

export const MERGE_ALL = "all";

export const RESOLVE_MODEL = "sonnet";

export const RESOLVE_EFFORT: SessionEffort = "medium";

export interface ResolvePolicy {
  model: string;
  effort: SessionEffort;
  always: boolean;
}

export interface MergeStep {
  kind: "merge";
  id: string | null;
  resolve: ResolvePolicy;
  place: ProblemPlace | null;
  route: DefinedRoute | null;
}

export interface SnapshotMergeStep {
  kind: "merge";
  id: string;
  joins: string;
  resolve: ResolvePolicy;
  transition: "goes-on";
  foreach: null;
  outputs: null;
  route: StepRoute | null;
  notify: null;
}

export interface LaneConflict {
  paths: string[];
  hunks: number;
}

export type LaneMergeOutcome =
  | { lane: string; outcome: "merged"; conflict: LaneConflict | null }
  | {
      lane: string;
      outcome: "conflict";
      paths: string[];
      hunks: number;
      before: string;
    }
  | { lane: string; outcome: "left-out"; conflict: LaneConflict | null };

export const MERGE_FAILURES = [
  "conflict",
  "git",
  "markers",
  "agent",
  "documents",
] as const;

export type MergeFailure = (typeof MERGE_FAILURES)[number];

export interface MergeReport {
  checked: LaneMergeOutcome[];
  commit: string | null;
  failure: MergeFailure | null;
}

export const MERGE_PHASES = [
  "checking",
  "merging",
  "resolving",
  "held",
  "done",
] as const;

export type MergePhase = (typeof MERGE_PHASES)[number];

export interface LaneMerge {
  lane: string;
  outcome: LaneMergeOutcome["outcome"];
  paths: string[];
  hunks: number;
}

export interface UnresolvedConflict {
  seq: number;
  lane: string;
  leavable: boolean;
}

export interface LeftConflict {
  seq: number;
  paths: string[];
  lanes: string[];
  place: VariantPlace | null;
  playedSince: boolean;
}

export type ResolveTarget =
  | { kind: "resolve"; lane: string; paths: string[]; hunks: number }
  | { kind: "review" };
