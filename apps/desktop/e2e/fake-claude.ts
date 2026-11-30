import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { test } from "@playwright/test";
import { fakeClaudePrint } from "@repo/host/test/claude-print";
import { fakeAgent } from "@repo/host/test/process-probe";

const EXECUTABLE = 0o755;

export const FAKE_CLAUDE_VERSION = "2.4.1";

function quoted(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function installFakeClaude(
  directory: string,
  stateFile: string,
): string {
  const bin = join(directory, "fake-claude-bin");
  mkdirSync(bin, { recursive: true });
  const script = join(bin, "claude");
  writeFileSync(
    script,
    [
      "#!/bin/sh",
      `if [ "$1" = "--version" ]; then echo '${FAKE_CLAUDE_VERSION} (Claude Code)'; exit 0; fi`,
      `if [ "$1" = "-p" ]; then exec ${quoted(process.execPath)} ${quoted(fakeClaudePrint)} "$@"; fi`,
      `exec ${quoted(process.execPath)} ${quoted(fakeAgent)} pty ${quoted(stateFile)} "$@"`,
      "",
    ].join("\n"),
  );
  chmodSync(script, EXECUTABLE);
  passGatekeeperFirstRunBeforeTheApp(script);
  return bin;
}

function passGatekeeperFirstRunBeforeTheApp(script: string): void {
  execFileSync(script, ["--version"], { stdio: "ignore" });
}

export function claudeSettings(args: readonly string[]): unknown {
  const at = args.indexOf("--settings");
  if (at === -1) {
    return null;
  }
  return JSON.parse(args[at + 1] ?? "null");
}

export function installSilentClaude(directory: string): string {
  const bin = join(directory, "silent-claude-bin");
  mkdirSync(bin, { recursive: true });
  const script = join(bin, "claude");
  writeFileSync(script, "#!/bin/sh\nsleep 600\n");
  chmodSync(script, EXECUTABLE);
  return script;
}

export type FakeClaudeMode =
  | "echo"
  | "bytes"
  | "exit-after"
  | { flood: number }
  | { burst: number; tail: number };

export function fakeClaudeEnv(
  bin: string,
  mode: FakeClaudeMode,
  searchPath: string = process.env.PATH ?? "",
): Record<string, string> {
  const path = [bin, searchPath].filter(Boolean).join(":");
  if (typeof mode === "string") {
    return { PATH: path, FAKE_AGENT_MODE: mode };
  }
  if ("burst" in mode) {
    return {
      PATH: path,
      FAKE_AGENT_MODE: "burst-exit",
      FAKE_AGENT_FLOOD_BYTES: String(mode.burst),
      FAKE_AGENT_TAIL_BYTES: String(mode.tail),
    };
  }
  return {
    PATH: path,
    FAKE_AGENT_MODE: "flood",
    FAKE_AGENT_FLOOD_BYTES: String(mode.flood),
  };
}

export function fakeClaudeState(): string {
  return test.info().outputPath("agents.ndjson");
}

export function fakeClaude(
  searchPath: string = process.env.PATH ?? "",
): Record<string, string> {
  const directory = test.info().outputPath("fake-claude");
  mkdirSync(directory, { recursive: true });
  return fakeClaudeEnv(
    installFakeClaude(directory, fakeClaudeState()),
    "echo",
    searchPath,
  );
}

export function fakeShellEnv(
  bin: string,
  mode: FakeClaudeMode,
): Record<string, string> {
  return { ...fakeClaudeEnv(bin, mode), SHELL: join(bin, "claude") };
}

function written(stateFile: string, name: string): number {
  if (!existsSync(stateFile)) {
    return 0;
  }
  return readFileSync(stateFile, "utf8")
    .split("\n")
    .filter((line) => line.includes('"written"'))
    .map((line): unknown => JSON.parse(line))
    .filter((entry) => Reflect.get(Object(entry), "name") === name)
    .reduce<number>(
      (most, entry) =>
        Math.max(most, Number(Reflect.get(Object(entry), "written"))),
      0,
    );
}

export function backgroundAnswers(stateFile: string): string[] {
  if (!existsSync(stateFile)) {
    return [];
  }
  return readFileSync(stateFile, "utf8")
    .split("\n")
    .filter((line) => line.includes('"background"'))
    .map((line): unknown => JSON.parse(line))
    .map((entry) => String(Reflect.get(Object(entry), "answer")));
}

function writtenEntries(stateFile: string): unknown[] {
  if (!existsSync(stateFile)) {
    return [];
  }
  const content = readFileSync(stateFile, "utf8");
  return content
    .slice(0, content.lastIndexOf("\n") + 1)
    .split("\n")
    .filter((line) => line !== "")
    .map((line): unknown => {
      try {
        return JSON.parse(line);
      } catch (error) {
        throw new Error(`the fake claude wrote a malformed line: ${line}`, {
          cause: error,
        });
      }
    });
}

function named(entry: unknown, name: string): boolean {
  return Reflect.get(Object(entry), "name") === name;
}

export function agentPids(stateFile: string): number[] {
  return writtenEntries(stateFile)
    .filter((entry) => named(entry, "pty"))
    .map((entry) => {
      const pid: unknown = Reflect.get(Object(entry), "pid");
      if (typeof pid !== "number") {
        throw new TypeError(
          `the fake claude reported no pid: ${JSON.stringify(entry)}`,
        );
      }
      return pid;
    });
}

export function floodWritten(stateFile: string): number {
  return written(stateFile, "flood");
}

export function linesWritten(stateFile: string): number {
  return written(stateFile, "lines");
}

export function laterWritten(stateFile: string): boolean {
  return written(stateFile, "later") > 0;
}

export function hookedLater(stateFile: string, event: string): boolean {
  return writtenEntries(stateFile).some(
    (entry) =>
      named(entry, "hook-later") &&
      Reflect.get(Object(entry), "event") === event,
  );
}

export function failedLater(stateFile: string): boolean {
  return written(stateFile, "fail-later") > 0;
}
