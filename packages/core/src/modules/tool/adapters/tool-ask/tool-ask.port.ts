import type {
  HeldVersion,
  ToolAsker,
  ToolGiven,
  ToolQuestion,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";

export const TOOL_ASK_PORT = Symbol("TOOL_ASK_PORT");

export interface ToolAskPlace {
  repoId: string | null;
  name: string;
  worktree: string | null;
}

export interface ToolAskInput {
  callId: string;
  place: ToolAskPlace;
  caller: ToolAsker;
  given: ToolGiven;
  defaults: string[];
  question: ToolQuestion;
  held: HeldVersion | null;
  stepConfirms: boolean;
  envFileUnreadable: boolean;
  signal: AbortSignal;
}

export type ToolAskAnswer =
  | { kind: "yes"; keeps: boolean }
  | { kind: "no" }
  | { kind: "again" };

export interface ToolAskPort {
  ask(input: ToolAskInput): Promise<ToolAskAnswer>;
}
