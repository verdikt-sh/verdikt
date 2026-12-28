import type { FrictionRefusalReason } from "@repo/core/modules/session/domain/services/friction-sentence/friction-sentence.domain-service";
import type { StepOutputRefusalReason } from "@repo/core/modules/session/domain/services/step-output/step-output.domain-service";
import type { CommandActor } from "@repo/core/modules/session/domain/session/command-actor.types";

export const HOOK_RECEIVER_PORT = Symbol("HOOK_RECEIVER_PORT");

export interface HookReport {
  token: string;
  n: number;
  event: string;
  body: unknown;
  bytes: number;
}

export interface FrictionArrival {
  token: string;
  text: string;
}

export type FrictionVerdict =
  | { accepted: true; refusal: null }
  | { accepted: false; refusal: string; reason: FrictionRefusalReason };

export type OutputVerdict =
  | { accepted: true; refusal: null }
  | { accepted: false; refusal: string; reason: StepOutputRefusalReason };

export type OnOutputArrival = (text: string) => OutputVerdict;

export type AnswerRefusalReason = "invalid" | "closed";

export type AnswerAcceptance =
  | { accepted: true; refusal: null }
  | { accepted: false; refusal: string; reason: AnswerRefusalReason };

export type OnAnswerArrival = (text: string) => Promise<AnswerAcceptance>;

export interface CommandArrival {
  text: string;
  write: (line: string) => void;
  signal: AbortSignal;
}

export type RunCommand = (arrival: CommandArrival) => Promise<void>;
export interface ToolArrival {
  words: readonly string[];
  left: AbortSignal;
}

export interface ToolReply {
  code: number;
  out: string;
  err: string;
}

export type OnToolArrival = (arrival: ToolArrival) => Promise<ToolReply>;

export type OnTool = (
  token: string,
  arrival: ToolArrival,
) => Promise<ToolReply | null>;

export interface ChannelArrivals {
  onOutput: OnOutputArrival;
  onAnswer: OnAnswerArrival | null;
  onCommand: RunCommand | null;
  onTool: OnToolArrival | null;
  onLabel: OnChannelLabel | null;
}

export interface OutputArrival {
  token: string;
  text: string;
}

export type OnOutput = (
  arrival: OutputArrival,
) => Promise<OutputVerdict | null>;

export interface FlowCheckArrival {
  token: string;
  name: string;
}

export interface FlowCheckVerdict {
  checked: boolean;
  passed: boolean;
  text: string;
}

export type CheckFlow = (
  sessionId: string,
  name: string,
) => Promise<FlowCheckVerdict>;

export type OnFlowCheck = (
  arrival: FlowCheckArrival,
) => Promise<FlowCheckVerdict | null>;

export type LabelVerdict = Omit<FlowCheckVerdict, "checked">;

export type LabelTask = (
  actor: CommandActor,
  text: string,
) => Promise<LabelVerdict>;

export type OnChannelLabel = (text: string) => Promise<LabelVerdict | null>;

export interface LabelArrival {
  token: string;
  text: string;
}

export type OnLabel = (arrival: LabelArrival) => Promise<LabelVerdict | null>;

export type OnHookReport = (report: HookReport) => void;

export type OnFriction = (arrival: FrictionArrival) => FrictionVerdict;

export type OnDiagnostics = (token: string) => Promise<string | null>;

export interface HookHandlers {
  onReport: OnHookReport;
  onFriction: OnFriction;
  onDiagnostics: OnDiagnostics;
  onOutput: OnOutput;
  onFlowCheck: OnFlowCheck;
  onLabel: OnLabel;
  commandOf: (token: string) => RunCommand | null;
  onTool: OnTool;
}

export interface HookReceiverPort {
  listen(handlers: HookHandlers): Promise<string>;
  admit(token: string): void;
  admitChannel(token: string, arrivals: ChannelArrivals): void;
  revoke(token: string): void;
  close(): Promise<void>;
}
