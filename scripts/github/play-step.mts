import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

export type StepConfig = {
  id?: string;
  name?: string;
  if?: string;
  run?: string;
  uses?: string;
  with?: Record<string, string>;
  env?: Record<string, string>;
};

type PlayedStep = {
  script: string;
  gh: string;
  env: Record<string, string>;
};

export type StepResult = {
  status: number | null;
  output: string;
  summary: string;
  stdout: string;
  calls: string[];
};

export function readRepoFile(path: string): string {
  return readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
}

export function playStep({ script, gh, env }: PlayedStep): StepResult {
  assert.ok(script);
  const folder = mkdtempSync(join(tmpdir(), "ci-step-"));
  try {
    const output = join(folder, "output");
    const summary = join(folder, "summary");
    const calls = join(folder, "calls");
    writeFileSync(output, "");
    writeFileSync(summary, "");
    writeFileSync(calls, "");
    writeFileSync(
      join(folder, "gh"),
      `#!/bin/bash\necho "$*" >> "${calls}"\n${gh}\n`,
      { mode: 0o755 },
    );
    const run = spawnSync("bash", ["-eo", "pipefail", "-c", script], {
      encoding: "utf8",
      cwd: folder,
      env: {
        PATH: [folder, process.env.PATH].join(delimiter),
        GITHUB_REPOSITORY: "acme/app",
        GH_REPO: "acme/app",
        GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: summary,
        ...env,
      },
    });
    return {
      status: run.status,
      output: readFileSync(output, "utf8").trim(),
      summary: readFileSync(summary, "utf8").trim(),
      stdout: run.stdout,
      calls: readFileSync(calls, "utf8").trim().split("\n"),
    };
  } finally {
    rmSync(folder, { recursive: true });
  }
}
