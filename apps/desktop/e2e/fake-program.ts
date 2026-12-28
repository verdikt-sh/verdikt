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

import { FALSE_BINARY } from "../../../scripts/test-env/isolated-env.mts";

const FAKE_BIN = "fake-agent-bin";

const EXECUTABLE = 0o755;

const FAKED_COMMANDS = ["codex", "grok"];

export interface FakeProgram {
  command: string;
  program: string;
  version: string;
  env: Readonly<Record<string, string>>;
}

function quoted(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function stateOf(command: string): string {
  return test.info().outputPath(`${command}-runs.ndjson`);
}

export function installFakeProgram(
  { command, program, version, env }: FakeProgram,
  answer: unknown,
): string {
  const directory = test.info().outputPath(`fake-${command}`);
  const bin = join(directory, FAKE_BIN);
  mkdirSync(bin, { recursive: true });
  const answerFile = join(directory, "answer.json");
  writeFileSync(answerFile, JSON.stringify(answer));
  const script = join(bin, command);
  writeFileSync(
    script,
    [
      "#!/bin/sh",
      `if [ "$1" = "--version" ]; then echo '${version}'; exit 0; fi`,
      ...Object.entries(env).map(
        ([name, value]) => `export ${name}=${quoted(value)}`,
      ),
      `exec ${quoted(process.execPath)} ${quoted(program)} ${quoted(stateOf(command))} ${quoted(answerFile)} "$@"`,
      "",
    ].join("\n"),
  );
  chmodSync(script, EXECUTABLE);
  execFileSync(script, ["--version"], { stdio: "ignore" });
  return bin;
}

export function finishSignIn(command: string, email: string): void {
  writeFileSync(`${stateOf(command)}.browser`, email);
}

export function withoutInstalledAgents(searchPath: string): string {
  return searchPath
    .split(":")
    .filter(
      (folder) =>
        basename(folder) === FAKE_BIN ||
        FAKED_COMMANDS.every(
          (command) =>
            !existsSync(join(folder, command)) ||
            realpathSync(join(folder, command)) === FALSE_BINARY,
        ),
    )
    .join(":");
}

export function runsOf(command: string): object[] {
  const state = stateOf(command);
  if (!existsSync(state)) {
    return [];
  }
  return readFileSync(state, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => Object(JSON.parse(line)) as object);
}
