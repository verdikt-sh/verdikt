import type {
  ScriptLogLine,
  ToolCall,
  ToolCallDetail,
  ToolGiven,
} from "@repo/sdk";

import type { LogEnding } from "~/features/task-work/lib/script-end";
import { messageText } from "~/lib/message-text";

type PlayedAt = {
  runId: string;
  seq: number;
  attempt: number | null;
  current: number;
};

type Ended = Pick<ToolCallDetail, "status" | "ending" | "exitCode" | "failure">;

type Around = {
  lines: readonly ScriptLogLine[];
  stepFailure: string | null;
};

const PLAIN = /^[\w@%+=:,./-]+$/u;

function shown(value: string): string {
  return PLAIN.test(value) ? value : JSON.stringify(value);
}

export function toolCommand(name: string, given: ToolGiven): string {
  return [
    "verdikt tool run",
    shown(name),
    ...Object.entries(given.values).flatMap(([input, values]) =>
      values.map((value) => `--${input} ${shown(value)}`),
    ),
    ...given.arguments.map(shown),
  ].join(" ");
}

export function callOfStep(
  calls: readonly ToolCall[],
  { runId, seq, attempt, current }: PlayedAt,
): ToolCall | null {
  let found: ToolCall | null = null;
  let foundAt = current - 1;
  for (const call of calls) {
    const { caller } = call;
    const isOfStep =
      caller.kind === "flow" &&
      caller.runId === runId &&
      caller.stepSeq === seq;
    if (!isOfStep) continue;
    if (caller.attempt === attempt) return call;
    if (attempt === null && caller.attempt > foundAt) {
      found = call;
      foundAt = caller.attempt;
    }
  }
  return found;
}

export function toolStepWord({
  ending,
  exitCode,
}: Pick<ToolCall, "ending" | "exitCode">): string {
  switch (ending) {
    case "code":
      return `exit ${String(exitCode)}`;
    case "signal":
      return "killed";
    case "timeout":
      return "timed out";
    case "interrupted":
      return "interrupted";
    case "not-started":
      return "did not start";
    case "refused":
      return "not run";
    case "stopped":
    case null:
      return "stopped";
  }
}

function endText({ ending, exitCode }: Ended): string | null {
  switch (ending) {
    case "code":
      return messageText("FLOW_STEP.CODE", { code: String(exitCode) });
    case "timeout":
      return messageText("FLOW_STEP.TIMEOUT");
    case "stopped":
      return messageText("FLOW_STEP.STOPPED");
    case "interrupted":
      return messageText("FLOW_STEP.INTERRUPTED");
    case "signal":
    case "not-started":
    case "refused":
    case null:
      return null;
  }
}

export function toolStepEnding(
  call: Ended,
  { lines, stepFailure }: Around,
): LogEnding | null {
  if (call.ending === null) return null;
  const failure = call.failure ?? stepFailure;
  const unsaid =
    call.ending === "code" &&
    failure !== null &&
    !lines.some(({ text }) => text.trim() === failure.trim());
  return {
    text: endText(call) ?? failure ?? messageText("TOOL.NOT_RUN"),
    tone: call.status === "passed" && stepFailure === null ? "muted" : "error",
    details: unsaid ? failure.split("\n") : [],
  };
}
