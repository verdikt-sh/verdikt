import { fakeCodexProgram } from "@repo/host/test/process-probe";

import { installFakeProgram, runsOf } from "./fake-program.js";

const COMMAND = "codex";

export type CodexRun = { args: string[]; cwd: string };

export function fakeCodex(answer: unknown = {}): string {
  return installFakeProgram(
    {
      command: COMMAND,
      program: fakeCodexProgram,
      version: "codex-cli 0.179.0",
    },
    answer,
  );
}

export function codexRuns(): CodexRun[] {
  return runsOf(COMMAND).map((run) => ({
    args: (Reflect.get(run, "args") as unknown[]).map(String),
    cwd: String(Reflect.get(run, "cwd")),
  }));
}
