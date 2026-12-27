import { Injectable } from "@nestjs/common";
import type { LogLine } from "@repo/core/libs/process/output-log";
import type {
  ToolCallEnd,
  ToolCallEnding,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type { ToolRunner } from "@repo/core/modules/tool/domain/tool/tool.types";

export interface ToolExit {
  stopped: boolean;
  timedOut: boolean;
  timeoutMs: number;
  code: number | null;
  signal: string | null;
  lines: readonly LogLine[];
  runner: ToolRunner;
}

export interface ToolStartError {
  command: string;
  code: string | null;
}

export interface ToolExitEnd {
  ending: ToolCallEnding;
  failure: string | null;
}

export const TOOL_CALLED_OFF =
  "It did not run: its task was turned off, or its run stopped.";
export const TOOL_ASKER_ENDED = {
  session: "It did not run: the session that asked for it ended.",
  step: "It did not run: the script that asked for it ended.",
} as const;
export const TOOL_CHANGED =
  "The tool changed just before it ran: read it again, then run it.";
export const TOOL_STOPPED = "It was stopped.";
const STEP_ARCHIVED =
  "The task was archived while this step ran. Press Retry to run it again.";

const SHOWN_LINES = 5;
const NODE = "node";
const TYPESCRIPT_UNREAD = /ERR_UNKNOWN_FILE_EXTENSION|SyntaxError/u;
const NODE_VERSION = /^Node\.js v(?<major>\d+)\.(?<minor>\d+)\./u;
const FIRST_MINOR_WITH_TYPESCRIPT: ReadonlyMap<number, number> = new Map([
  [22, 18],
  [23, 6],
]);
const EVERY_MINOR_FROM = 24;
const SECOND_MS = 1000;
const DURATION_UNITS = [
  { ms: 60 * 60 * SECOND_MS, word: "hour" },
  { ms: 60 * SECOND_MS, word: "minute" },
  { ms: SECOND_MS, word: "second" },
];

const TAKEN_OUT = "•••";
const LONGEST_COMMON = 3;
const SPECIAL = /[\\^$.*+?()[\]{}|]/gu;

export function notRun(
  ending: ToolCallEnd["ending"],
  failure: string,
): ToolCallEnd {
  return { ending, failure, exitCode: null, outputs: null };
}

@Injectable()
export class ToolEndingDomainService {
  public reasonOf({
    error,
    given,
  }: {
    error: unknown;
    given: readonly string[];
  }): string {
    if (!(error instanceof Error)) {
      return "not an error";
    }
    const written = given
      .flatMap((value) => [value, JSON.stringify(value).slice(1, -1)])
      .filter((value) => value !== "")
      .toSorted((a, b) => b.length - a.length)
      .map((value) => {
        const literal = value.replaceAll(SPECIAL, String.raw`\$&`);
        return value.length > LONGEST_COMMON
          ? literal
          : String.raw`(?<![\p{L}\p{N}_])${literal}(?![\p{L}\p{N}_])`;
      });
    const message =
      written.length === 0
        ? error.message
        : error.message.replaceAll(
            new RegExp(written.join("|"), "gu"),
            TAKEN_OUT,
          );
    return `${error.name}: ${message}`;
  }

  public endOf(exit: ToolExit): ToolExitEnd {
    if (exit.stopped) {
      return { ending: "stopped", failure: TOOL_STOPPED };
    }
    if (exit.timedOut) {
      return {
        ending: "timeout",
        failure: `It was stopped after ${this.spoken(exit.timeoutMs)}, its time limit.`,
      };
    }
    if (exit.signal !== null) {
      return { ending: "signal", failure: `It was ended by ${exit.signal}.` };
    }
    return {
      ending: "code",
      failure: exit.code === 0 ? null : this.wordsOf(exit),
    };
  }

  public isCutShort({ ending, failure }: ToolCallEnd): boolean {
    return (
      ending === "stopped" ||
      (ending === "refused" && failure === TOOL_CALLED_OFF)
    );
  }

  public cutByArchive(end: ToolCallEnd): ToolCallEnd {
    return { ...end, failure: STEP_ARCHIVED };
  }

  public notStarted({ command, code }: ToolStartError): string {
    if (code === "ENOENT") {
      return command.includes("/")
        ? `${command} does not exist.`
        : `${command} is not on your PATH.`;
    }
    if (code === "EACCES") {
      return `${command} is not a program this computer can run.`;
    }
    return code === "E2BIG"
      ? "Its values are too long to be passed to a script."
      : "Verdikt could not start it: see the app's log for the reason.";
  }

  private wordsOf(exit: ToolExit): string {
    return (
      this.oldNode(exit) ??
      this.lastLines(exit.lines, "err") ??
      this.lastLines(exit.lines, "out") ??
      (exit.code === null
        ? "It ended without saying how."
        : `It exited with code ${String(exit.code)}.`)
    );
  }

  private oldNode({ lines, runner }: ToolExit): string | null {
    const errors = lines
      .filter(({ stream }) => stream === "err")
      .map(({ text }) => text);
    if (
      runner.language !== "ts" ||
      runner.runsWith !== NODE ||
      !errors.some((text) => TYPESCRIPT_UNREAD.test(text))
    ) {
      return null;
    }
    const version =
      errors
        .map((text) => NODE_VERSION.exec(text)?.groups ?? null)
        .findLast((groups) => groups !== null) ?? null;
    if (version === null) {
      return this.cannotReadTypeScript("The Node");
    }
    const { major = "", minor = "" } = version;
    return this.readsTypeScript(Number(major), Number(minor))
      ? null
      : this.cannotReadTypeScript(`The Node ${major}.${minor}`);
  }

  private cannotReadTypeScript(node: string): string {
    return `${node} on your PATH cannot read TypeScript: it takes Node 22.18 or later.`;
  }

  private readsTypeScript(major: number, minor: number): boolean {
    const first = FIRST_MINOR_WITH_TYPESCRIPT.get(major) ?? null;
    return first === null ? major >= EVERY_MINOR_FROM : minor >= first;
  }

  private lastLines(
    lines: readonly LogLine[],
    stream: LogLine["stream"],
  ): string | null {
    const words = lines
      .filter((line) => line.stream === stream && line.text.trim() !== "")
      .slice(-SHOWN_LINES)
      .map(({ text }) => text);
    return words.length === 0 ? null : words.join("\n");
  }

  private spoken(ms: number): string {
    const unit = DURATION_UNITS.find((known) => ms % known.ms === 0) ?? null;
    if (unit === null) {
      return `${String(ms)} ms`;
    }
    const count = ms / unit.ms;
    return `${String(count)} ${unit.word}${count === 1 ? "" : "s"}`;
  }
}
