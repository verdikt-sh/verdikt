import type {
  FlowChoices,
  FlowLaunchFrom,
  FlowTaskRead,
  StepTarget,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { StartQuestion } from "@repo/core/modules/flow/services/flow-start-check/flow-start-check.service";
import type { SessionView } from "@repo/core/modules/session/session.service";

export interface ExpandInput {
  repoId: string;
  prompt: string;
  choices: FlowChoices;
  inputs: Readonly<Record<string, string>> | null;
  from: FlowLaunchFrom | FlowTaskRead;
  startRef: string | null;
  taskId: string | null;
}

export interface SignInFlowInput extends ExpandInput {
  server: string;
}

export interface TrustFlowInput extends ExpandInput {
  questions: readonly StartQuestion[];
}

export interface FlowStart {
  session: SessionView | null;
  flowStep: StepTarget | null;
}

export interface NextStepInput {
  sessionId: string;
  fromStep: number;
}

export interface ReplyEndedInput {
  sessionId: string;
  lastAssistantMessage: string | null;
  stepIndex: number | null;
}

export interface ReplyEndedNowInput {
  sessionId: string;
  emittedFor: number;
  marker: boolean;
}
