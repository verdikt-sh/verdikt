import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";

import { test } from "@playwright/test";

import { appDir } from "./launch-app.js";

const CLIENT = join(appDir, "dist/cli/verdikt.cjs");
const PATIENCE_MS = 60_000;

export type CommandRan = { exit: number; out: string; err: string };

function electronProgram(): string {
  const program: unknown = createRequire(import.meta.url)("electron");
  return process.env.VERDIKT_E2E_EXECUTABLE ?? String(program);
}

export function runCommand(...argv: readonly string[]): Promise<CommandRan> {
  return new Promise((resolve) => {
    const client = execFile(
      electronProgram(),
      [CLIENT, ...argv],
      {
        cwd: test.info().outputPath(),
        timeout: PATIENCE_MS,
        env: {
          ELECTRON_RUN_AS_NODE: "1",
          PATH: "/usr/bin:/bin",
          VERDIKT_COMMAND_HOME: test.info().outputPath("user-data"),
        },
      },
      (error, out, err) => {
        const code: unknown = error === null ? 0 : error.code;
        resolve({ exit: typeof code === "number" ? code : -1, out, err });
      },
    );
    client.stdin?.end();
  });
}

export async function commandData(
  ...argv: readonly string[]
): Promise<unknown> {
  const { exit, out, err } = await runCommand(...argv, "--json");
  if (exit !== 0) {
    throw new Error(
      `verdikt ${argv.join(" ")} ended with ${exit}: ${out}${err}`,
    );
  }
  return JSON.parse(out);
}
