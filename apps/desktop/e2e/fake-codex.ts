import { fakeCodexProgram } from "@repo/host/test/process-probe";

import { installFakeProgram, runsOf } from "./fake-program.js";

const COMMAND = "codex";

export type CodexRun = {
  args: string[];
  cwd: string;
  conversation: string;
  account: string;
};

export function fakeCodex(
  answer: unknown = {},
  { shell = null }: { shell?: string | null } = {},
): string {
  return installFakeProgram(
    {
      command: COMMAND,
      program: fakeCodexProgram,
      version: "codex-cli 0.179.0",
      env: shell === null ? {} : { FAKE_CODEX_SHELL: shell },
    },
    answer,
  );
}

export function codexRuns(): CodexRun[] {
  return runsOf(COMMAND).map((run) => ({
    args: (Reflect.get(run, "args") as unknown[]).map(String),
    cwd: String(Reflect.get(run, "cwd")),
    conversation: String(Reflect.get(run, "conversation")),
    account: String(Reflect.get(run, "account")),
  }));
}
