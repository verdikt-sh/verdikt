import type {
  FlowChoices,
  FlowLaunch,
  FlowLaunchFrom,
  FlowTaskRead,
  StepTarget,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { OutsideValues } from "@repo/core/modules/flow/domain/flow/outside-values.types";
import type { ShownFlowTrust } from "@repo/core/modules/flow/domain/flow/tool-trust.types";
import type { StartQuestion } from "@repo/core/modules/flow/services/flow-start-check/flow-start-check.service";
import type {
  SessionPermissionMode,
  SessionView,
} from "@repo/core/modules/session/session.service";
import type { ShownTool } from "@repo/core/modules/tool/tool.service";

export interface ExpandInput {
  repoId: string;
  prompt: string;
  agent?: string | null;
  choices: FlowChoices;
  stepsAgent?: string | null;
  inputs: Readonly<Record<string, string>> | null;
  from: FlowLaunchFrom | FlowTaskRead;
  startRef: string | null;
  taskId: string | null;
  ranWith?: Readonly<Record<string, string>>;
  outside?: OutsideValues | null;
  permissionCap?: SessionPermissionMode | null;
}

export interface SignInFlowInput extends ExpandInput {
  server: string;
}

export interface TrustFlowInput extends ExpandInput {
  questions: readonly StartQuestion[];
  tools?: readonly ShownTool[];
  flowTrusts?: readonly ShownFlowTrust[];
}

export interface StartedLaunch {
  launch: FlowLaunch;
  withoutTools: readonly string[];
  askToolsOf: readonly string[];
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
