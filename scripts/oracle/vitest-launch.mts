import { existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";

import type { TestResults } from "./law-failure.mts";
import { testResultsOf } from "./law-failure.mts";
import { type Launch, readJson } from "./night-task.mts";

interface CampaignRequest {
  packageDir: string;
  spec: string;
  title: string;
  dir: string;
  env: Readonly<Record<string, string>>;
}

const CAMPAIGN_CONFIG = join(import.meta.dirname, "campaign/vitest.config.ts");
const RESULTS_FILE = "vitest.json";
const PNPM_VITEST = "pnpm exec vitest";

export function packageDirOf(file: string): string {
  let dir = dirname(file);
  while (!existsSync(join(dir, "package.json"))) {
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`No package.json above ${file}`);
    dir = parent;
  }
  return dir;
}

export function vitestOf(packageDir: string): string {
  return join(packageDir, "node_modules/vitest/vitest.mjs");
}

function resultFlags(dir: string): string[] {
  return [
    "--testTimeout=0",
    `--config=${CAMPAIGN_CONFIG}`,
    "--reporter=default",
    "--reporter=json",
    `--outputFile.json=${join(dir, RESULTS_FILE)}`,
  ];
}

export function campaignLaunch({
  packageDir,
  spec,
  title,
  dir,
  env,
}: CampaignRequest): Launch {
  return {
    file: process.execPath,
    args: [
      vitestOf(packageDir),
      "run",
      "--project",
      "oracle",
      relative(packageDir, spec),
      "-t",
      title,
      ...resultFlags(dir),
    ],
    cwd: packageDir,
    env,
  };
}

function quoted(text: string): string {
  return `'${text.replaceAll("'", String.raw`'\''`)}'`;
}

export function replayLaunch(
  { replay, packageDir }: { replay: string; packageDir: string },
  dir: string,
): Launch {
  const direct = `${quoted(process.execPath)} ${quoted(vitestOf(packageDir))}`;
  const at = replay.lastIndexOf(PNPM_VITEST);
  const command =
    at === -1
      ? replay
      : replay.slice(0, at) + direct + replay.slice(at + PNPM_VITEST.length);
  return {
    file: "/bin/sh",
    args: ["-c", [command, ...resultFlags(dir).map(quoted)].join(" ")],
    cwd: packageDir,
    env: {},
  };
}

export function readResults(dir: string): TestResults | null {
  return testResultsOf(readJson(join(dir, RESULTS_FILE)));
}
