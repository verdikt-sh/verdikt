import type {
  ScriptName,
  ScriptRun,
  ScriptRunEnd,
  StepScriptRun,
} from "@repo/sdk";

import { formatSeconds } from "~/lib/format";
import { messageText } from "~/lib/message-text";
import type { MessageCode } from "~/lib/messages";
import { scriptFileName } from "~/lib/script-file";

export type LogEnding = {
  text: string;
  tone: "error" | "muted";
  details: string[];
};

type ScriptMessages = { declined: MessageCode; failed: MessageCode };

const SCRIPT_MESSAGES = {
  launch: {
    declined: "SCRIPT.LAUNCH_DECLINED",
    failed: "SCRIPT.LAUNCH_FAILED",
  },
  teardown: {
    declined: "SCRIPT.TEARDOWN_DECLINED",
    failed: "SCRIPT.TEARDOWN_FAILED",
  },
} as const satisfies Record<ScriptName, ScriptMessages>;

export function scriptMessages(
  script: ScriptName,
): (typeof SCRIPT_MESSAGES)[ScriptName] {
  return SCRIPT_MESSAGES[script];
}

function secondsBetween(startedAt: string | null, endedAt: string | null) {
  if (startedAt === null || endedAt === null) {
    return null;
  }
  return (Date.parse(endedAt) - Date.parse(startedAt)) / 1000;
}

function endOf(file: string, end: ScriptRunEnd): string {
  const seconds = secondsBetween(end.startedAt, end.endedAt);
  const after = seconds === null ? null : formatSeconds(seconds);
  switch (end.failure) {
    case "exit":
    case null:
      return end.exitCode === null || after === null
        ? messageText("SCRIPT.STOPPED_EARLY", { file })
        : messageText("SCRIPT.EXITED", {
            file,
            code: String(end.exitCode),
            seconds: after,
          });
    case "signal":
      return end.signal === null || after === null
        ? messageText("SCRIPT.STOPPED_EARLY", { file })
        : messageText("SCRIPT.SIGNALED", {
            file,
            signal: end.signal,
            seconds: after,
          });
    case "spawn":
      return messageText("SCRIPT.NOT_STARTED", { file });
    case "prepare":
      return messageText("SCRIPT.NOT_PREPARED", { file });
    case "unreadable":
      return messageText("SCRIPT.UNREADABLE", { file });
    case "interrupted":
      return messageText("SCRIPT.INTERRUPTED", { file });
    case "stopped":
      return messageText("SCRIPT.STOPPED", { file });
  }
}

export function scriptEndLine(run: ScriptRun): string | null {
  const file = scriptFileName(run);
  if (run.state.status === "idle") {
    return messageText("SCRIPT.NEVER_RAN", { file });
  }
  const { end } = run.state;
  if (run.state.status !== "failed" || end === null) {
    return null;
  }
  return endOf(file, end);
}

function pathLines(file: string, pathSeen: string | null): string[] {
  return pathSeen === null
    ? []
    : [messageText("SCRIPT.PATH_SEEN", { file }), pathSeen];
}

export function scriptPathLines(run: ScriptRun): string[] {
  return run.state.status === "failed"
    ? pathLines(scriptFileName(run), run.state.end?.pathSeen ?? null)
    : [];
}

function stepEndText(step: StepScriptRun): string | null {
  const path = `./${step.script}`;
  switch (step.ending) {
    case null:
      return null;
    case "code":
      return step.exitCode === null
        ? messageText("FLOW_STEP.NOT_STARTED")
        : messageText("FLOW_STEP.CODE", { code: String(step.exitCode) });
    case "signal":
      return messageText("FLOW_STEP.SIGNAL", { signal: step.signal ?? "" });
    case "timeout":
      return messageText("FLOW_STEP.TIMEOUT");
    case "changed":
      return messageText("FLOW_STEP.CHANGED", { path });
    case "untrusted":
      return messageText("FLOW_STEP.UNTRUSTED", { path });
    case "worktree-failed":
      return messageText("FLOW_STEP.WORKTREE_FAILED");
    case "interrupted":
      return messageText("FLOW_STEP.INTERRUPTED");
    case "stopped":
      return messageText("FLOW_STEP.STOPPED");
    case "budget":
      return messageText("FLOW_STEP.BUDGET");
  }
}

function notFoundLines(step: StepScriptRun): string[] {
  return [
    ...(step.missingCommand === null
      ? []
      : [
          messageText("FLOW_STEP.COMMAND_NOT_FOUND", {
            command: step.missingCommand,
          }),
        ]),
    ...pathLines(scriptFileName({ file: step.script }), step.pathSeen),
  ];
}

function reasonLines(step: StepScriptRun, reason: string | null): string[] {
  const unsaid =
    step.ending === "code" &&
    step.exitCode === null &&
    reason !== null &&
    !step.log.lines.some(({ text }) => text.trim() === reason.trim());
  return unsaid ? reason.split(/(?<=\.)\s+(?=[A-Z])/u) : [];
}

export function stepScriptEnding(
  step: StepScriptRun,
  reason: string | null = null,
): LogEnding | null {
  const text = stepEndText(step);
  if (text === null) {
    return null;
  }
  return {
    text,
    tone: step.status === "success" ? "muted" : "error",
    details: [...reasonLines(step, reason), ...notFoundLines(step)],
  };
}

export function stepScriptWord(step: StepScriptRun): string {
  switch (step.ending) {
    case "code":
      return step.exitCode === null
        ? "did not start"
        : `exit ${String(step.exitCode)}`;
    case "signal":
      return step.signal ?? "signal";
    case "timeout":
      return "timed out";
    case "changed":
      return "changed";
    case "untrusted":
      return "not trusted";
    case "worktree-failed":
      return "no worktree";
    case "interrupted":
      return "interrupted";
    case "budget":
      return messageText("FLOW_STEP.BUDGET_REACHED");
    case "stopped":
    case null:
      return "stopped";
  }
}
