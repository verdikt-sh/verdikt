import type { LogLine } from "@repo/core/libs/process/output-log";
import type { ToolLevel } from "@repo/core/modules/tool/domain/tool/tool.types";

export type ToolCallStatus =
  | "waiting"
  | "running"
  | "passed"
  | "failed"
  | "refused";

export type ToolCallEnding =
  | "code"
  | "signal"
  | "timeout"
  | "stopped"
  | "interrupted"
  | "not-started"
  | "refused";

export type ToolCaller =
  | { kind: "person" }
  | { kind: "agent"; taskId: string; sessionId: string }
  | { kind: "flow"; taskId: string; runId: string; stepSeq: number };

export interface ToolGiven {
  values: Record<string, string[]>;
  arguments: string[];
}

export interface KeptGiven extends ToolGiven {
  masked: { values: string[]; arguments: boolean };
}

export interface ShownTool {
  level: ToolLevel;
  fingerprint: string;
}

export interface ToolCallOutput {
  name: string;
  value: string | null;
  isCut: boolean;
}

export interface ToolCallLog {
  lines: LogLine[];
  dropped: number;
}

export interface ToolCallEnd {
  ending: ToolCallEnding;
  exitCode: number | null;
  failure: string | null;
  outputs: ToolCallOutput[] | null;
}

export type ToolQuestion =
  | { kind: "trust"; fingerprint: string }
  | { kind: "confirm" }
  | { kind: "secrets"; names: string[] };

export type ToolGateVerdict =
  | { kind: "run" }
  | { kind: "ask"; question: ToolQuestion }
  | { kind: "refuse"; reason: string }
  | { kind: "fail"; reason: string };
