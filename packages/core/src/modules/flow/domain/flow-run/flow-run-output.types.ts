import type {
  StepOutput,
  StepRunEntity,
} from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type { RunStatus } from "@repo/core/modules/flow/domain/flow/flow.types";

export interface OutputInput {
  seq: number;
  output: StepOutput;
  at: Date;
}

export interface EnterInput extends OutputInput {
  nextSessionId: string | null;
}

export type Entered =
  | { kind: "ignored" }
  | { kind: "recorded" }
  | { kind: "over"; status: RunStatus }
  | { kind: "next"; step: StepRunEntity };

export interface RerunInput {
  seq: number;
  sessionId: string | null;
  at: Date;
}
