import { fakeGrokProgram } from "@repo/host/test/process-probe";

import { installFakeProgram, runsOf } from "./fake-program.js";

const COMMAND = "grok";

export type GrokRun = {
  args: string[];
  cwd: string;
  conversation: string;
  account: string;
  config: string;
};

export function fakeGrok(
  answer: unknown = {},
  env: Readonly<Record<string, string>> = {},
): string {
  return installFakeProgram(
    {
      command: COMMAND,
      program: fakeGrokProgram,
      version: "grok 2.0.25 (d45bc0d81417) [unified]",
      env,
    },
    answer,
  );
}

export function grokRuns(): GrokRun[] {
  return runsOf(COMMAND).map((run) => ({
    args: (Reflect.get(run, "args") as unknown[]).map(String),
    cwd: String(Reflect.get(run, "cwd")),
    conversation: String(Reflect.get(run, "conversation")),
    account: String(Reflect.get(run, "account")),
    config: String(Reflect.get(run, "config")),
  }));
}
