import { realpathSync } from "node:fs";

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
  {
    shell = "",
    trusts = null,
  }: { shell?: string; trusts?: string | null } = {},
): string {
  return installFakeProgram(
    {
      command: COMMAND,
      program: fakeCodexProgram,
      version: "codex-cli 0.179.0",
      env: {
        FAKE_CODEX_SHELL: shell,
        FAKE_CODEX_TRUSTS: trusts === null ? "" : realpathSync(trusts),
      },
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
