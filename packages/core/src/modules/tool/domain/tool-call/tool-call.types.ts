import type { LogLine } from "@repo/core/libs/process/output-log";
import type {
  ToolConfirm,
  ToolLevel,
} from "@repo/core/modules/tool/domain/tool/tool.types";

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

export interface ToolAgentCaller {
  kind: "agent";
  taskId: string;
  sessionId: string;
  agent: string;
}

export interface ToolFlowCaller {
  kind: "flow";
  taskId: string;
  runId: string;
  stepSeq: number;
  attempt: number;
  flow: string;
}

export type ToolAsker = ToolAgentCaller | ToolFlowCaller;

export interface ToolNotificationCaller {
  kind: "notification";
  event: string;
}

export type ToolCaller =
  | { kind: "person" }
  | ToolNotificationCaller
  | ToolAsker;

export interface ToolTriggerCaller {
  kind: "trigger";
}

export function isToolAsker(
  caller: ToolCaller | ToolTriggerCaller,
): caller is ToolAsker {
  return caller.kind === "agent" || caller.kind === "flow";
}

export interface ToolCallRules {
  flowTrusts: boolean;
  confirmAtStart: ToolConfirm;
  stepConfirms: boolean | null;
}

export const USUAL_RULES: ToolCallRules = {
  flowTrusts: false,
  confirmAtStart: "none",
  stepConfirms: false,
};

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
  isText: boolean;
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
  | {
      kind: "confirm";
      fingerprint: string;
      confirm: Exclude<ToolConfirm, "none">;
    }
  | { kind: "secret"; fingerprint: string; secret: string };

export interface HeldVersion {
  secrets: string[];
  confirm: ToolConfirm;
}

export type ToolGateVerdict =
  | { kind: "run" }
  | { kind: "ask"; question: ToolQuestion }
  | { kind: "refuse"; reason: string }
  | { kind: "fail"; reason: string };
