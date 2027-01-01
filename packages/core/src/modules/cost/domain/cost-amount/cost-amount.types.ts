import type { ShownGapReason } from "@repo/core/modules/cost/domain/cost-gap/cost-gap.types";
import type { CostStep } from "@repo/core/modules/cost/domain/cost-place/cost-place.types";

export type NotKnownReason = ShownGapReason | "no-price";

export interface NotKnown {
  reason: NotKnownReason;
  sessions: number;
  taskId: string;
  taskTitle: string;
  agent: string;
  model: string | null;
}

export interface Amount {
  usd: number | null;
  notKnown: NotKnown[];
}

type StepAttempt = Pick<CostStep, "runId" | "seq" | "attempt">;

export interface RunAmount {
  runId: string;
  parent: StepAttempt | null;
  amount: Amount;
}

export interface StepAmount extends StepAttempt {
  amount: Amount;
}

export interface TaskCost {
  total: Amount;
  runs: RunAmount[];
  steps: StepAmount[];
  sessions: { sessionId: string; amount: Amount }[];
}
