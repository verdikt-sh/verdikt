import type {
  ToolCaller,
  ToolQuestion,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";

export const TOOL_ASK_PORT = Symbol("TOOL_ASK_PORT");

export interface ToolAskInput {
  callId: string;
  tool: string;
  caller: ToolCaller;
  question: ToolQuestion;
  signal: AbortSignal;
}

export type ToolAskAnswer = "yes" | "no";

export interface ToolAskPort {
  ask(input: ToolAskInput): Promise<ToolAskAnswer>;
}
