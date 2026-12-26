import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { FlowLaunch } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { VariantMove } from "@repo/core/modules/flow/domain/services/kept-variant/kept-variant.domain-service";
import type {
  AgainStart,
  ModifiedPlan,
} from "@repo/core/modules/flow/domain/services/run-again/run-again.types";

export type CodeStart = "stays" | "before" | "left" | "now";

export interface RunCodeView {
  current: string | null;
  branch: string;
  start: CodeStart;
  checkpoints: string[];
  blocked: string | null;
}

export interface CodeOutlookInput {
  plan: ModifiedPlan | null;
  number: number;
}

export interface CodeLeaving {
  again: FlowRunAggregate;
  start: AgainStart;
  launch: FlowLaunch;
  inWorktree: boolean;
}

export interface VariantsCarried {
  taskId: string;
  moves: readonly VariantMove[];
}

export type VariantCarry = (carried: VariantsCarried) => Promise<void>;
