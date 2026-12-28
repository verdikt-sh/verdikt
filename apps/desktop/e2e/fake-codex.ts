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

const EXECUTABLE = 0o755;

const FAKE_CODEX_VERSION = "codex-cli 0.179.0";

export type CodexRun = { args: string[]; cwd: string };

function quoted(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

const RECORDER = `const { spawnSync } = require("node:child_process");
const { appendFileSync, readFileSync, writeFileSync } = require("node:fs");
const [state, answer, shell, ...args] = process.argv.slice(2);
appendFileSync(state, JSON.stringify({ args, cwd: process.cwd() }) + "\\n");
if (shell !== "") spawnSync("/bin/sh", ["-c", shell], { stdio: "inherit" });
const at = args.indexOf("-o");
if (at !== -1) writeFileSync(args[at + 1], process.env.FAKE_CODEX_ANSWER ?? readFileSync(answer, "utf8"));
`;

function installFakeCodex(
  directory: string,
  stateFile: string,
  { answer, shell }: { answer: unknown; shell: string },
): string {
  const bin = join(directory, "fake-codex-bin");
  mkdirSync(bin, { recursive: true });
  const recorder = join(directory, "fake-codex-recorder.cjs");
  const answerFile = join(directory, "fake-codex-answer.json");
  writeFileSync(recorder, RECORDER);
  writeFileSync(answerFile, JSON.stringify(answer));
  const script = join(bin, "codex");
  writeFileSync(
    script,
    [
      "#!/bin/sh",
      `if [ "$1" = "--version" ]; then echo '${FAKE_CODEX_VERSION}'; exit 0; fi`,
      `exec ${quoted(process.execPath)} ${quoted(recorder)} ${quoted(stateFile)} ${quoted(answerFile)} ${quoted(shell)} "$@"`,
      "",
    ].join("\n"),
  );
  chmodSync(script, EXECUTABLE);
  execFileSync(script, ["--version"], { stdio: "ignore" });
  return bin;
}

function fakeCodexState(): string {
  return test.info().outputPath("codex-runs.ndjson");
}

export function fakeCodex(
  answer: unknown,
  { shell = "" }: { shell?: string } = {},
): string {
  const directory = test.info().outputPath("fake-codex");
  mkdirSync(directory, { recursive: true });
  return installFakeCodex(directory, fakeCodexState(), { answer, shell });
}

export function codexRuns(): CodexRun[] {
  const state = fakeCodexState();
  if (!existsSync(state)) {
    return [];
  }
  return readFileSync(state, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line): unknown => JSON.parse(line))
    .map((entry) => ({
      args: (Reflect.get(Object(entry), "args") as unknown[]).map(String),
      cwd: String(Reflect.get(Object(entry), "cwd")),
    }));
}
