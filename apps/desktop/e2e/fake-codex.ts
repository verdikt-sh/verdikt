import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";

import { test } from "@playwright/test";
import { fakeCodexProgram } from "@repo/host/test/process-probe";

import { FALSE_BINARY } from "../../../scripts/test-env/isolated-env.mts";

const FAKE_CODEX_BIN = "fake-codex-bin";

const EXECUTABLE = 0o755;

const FAKE_CODEX_VERSION = "codex-cli 0.179.0";

export type CodexRun = { args: string[]; cwd: string };

function quoted(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function installFakeCodex(
  directory: string,
  stateFile: string,
  answer: unknown,
): string {
  const bin = join(directory, FAKE_CODEX_BIN);
  mkdirSync(bin, { recursive: true });
  const answerFile = join(directory, "fake-codex-answer.json");
  writeFileSync(answerFile, JSON.stringify(answer));
  const script = join(bin, "codex");
  writeFileSync(
    script,
    [
      "#!/bin/sh",
      `if [ "$1" = "--version" ]; then echo '${FAKE_CODEX_VERSION}'; exit 0; fi`,
      `exec ${quoted(process.execPath)} ${quoted(fakeCodexProgram)} ${quoted(stateFile)} ${quoted(answerFile)} "$@"`,
      "",
    ].join("\n"),
  );
  chmodSync(script, EXECUTABLE);
  execFileSync(script, ["--version"], { stdio: "ignore" });
  return bin;
}

export function withoutInstalledCodex(searchPath: string): string {
  return searchPath
    .split(":")
    .filter(
      (folder) =>
        basename(folder) === FAKE_CODEX_BIN ||
        !existsSync(join(folder, "codex")) ||
        realpathSync(join(folder, "codex")) === FALSE_BINARY,
    )
    .join(":");
}

function fakeCodexState(): string {
  return test.info().outputPath("codex-runs.ndjson");
}

export function fakeCodex(answer: unknown = {}): string {
  const directory = test.info().outputPath("fake-codex");
  mkdirSync(directory, { recursive: true });
  return installFakeCodex(directory, fakeCodexState(), answer);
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
