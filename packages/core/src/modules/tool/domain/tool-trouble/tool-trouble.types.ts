import type {
  KeptGiven,
  ToolCallEnding,
  ToolCaller,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";

export interface FailedToolCall {
  tool: string;
  at: Date;
  caller: ToolCaller["kind"];
  given: KeptGiven;
  ending: ToolCallEnding | null;
  exitCode: number | null;
  failure: string | null;
}

export interface NotedFriction {
  at: Date;
  sentence: string;
}

export interface ToolTroubles {
  since: Date;
  calls: FailedToolCall[];
  hasMoreCalls: boolean;
  frictions: NotedFriction[];
  hasMoreFrictions: boolean;
}
