import { access, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { inspect } from "node:util";

import type { TestContext } from "vitest";
import { z } from "zod";

export interface Replay {
  oracle: string;
  start: string;
  actions: readonly string[];
}

export interface KnownFailure {
  law: string;
  start: string;
  actions: readonly string[];
}

const PROJECT = "oracle";

const knownSchema = z.array(
  z.object({
    oracle: z.string(),
    law: z.string(),
    start: z.string(),
    actions: z.array(z.string()),
  }),
);

export function shown(value: unknown): string {
  return inspect(value, { depth: 6 });
}

export function now(): number {
  return performance.now();
}

async function packageOf(file: string): Promise<string> {
  let dir = dirname(file);
  for (;;) {
    try {
      await access(join(dir, "package.json"));
      return dir;
    } catch (error) {
      const parent = dirname(dir);
      if (parent === dir) {
        throw new Error(`No package.json above ${file}`, { cause: error });
      }
      dir = parent;
    }
  }
}

export async function specOf({ file }: TestContext["task"]): Promise<string> {
  return relative(await packageOf(file.filepath), file.filepath);
}

function quoted(value: string): string {
  return /^\w+$/u.test(value)
    ? value
    : `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

function runCommand(
  env: Readonly<Record<string, string>>,
  { spec, title }: { spec: string; title: string },
): string {
  const given = Object.entries(env).map(
    ([name, value]) => `${name}=${quoted(value)}`,
  );
  return `${given.join(" ")} pnpm exec vitest run --project ${PROJECT} ${spec} -t "${title}"`;
}

export function replayCommand(replay: Replay, spec: string): string {
  return runCommand(
    { VERDIKT_ORACLE_REPLAY: JSON.stringify(replay) },
    { spec, title: "exhaustive oracle" },
  );
}

export function seedCommand(
  { seed, runs, laws }: { seed: number; runs: number; laws: readonly string[] },
  spec: string,
): string {
  return runCommand(
    {
      VERDIKT_ORACLE_SEED: String(seed),
      VERDIKT_ORACLE_RUNS: String(runs),
      ...(laws.length === 0
        ? {}
        : { VERDIKT_ORACLE_KNOWN_LAWS: laws.join(",") }),
    },
    { spec, title: "holds its laws over" },
  );
}

export async function writeReport(
  dir: string,
  report: Readonly<Record<string, unknown>> & { oracle: string },
): Promise<void> {
  await mkdir(dir, { recursive: true });
  const name = report.oracle.toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-");
  const path = join(dir, `${name}.json`);
  await writeFile(`${path}.part`, `${JSON.stringify(report, null, 2)}\n`);
  await rename(`${path}.part`, path);
}

export async function knownFailuresOf(oracle: string): Promise<KnownFailure[]> {
  const path = process.env.VERDIKT_ORACLE_KNOWN;
  if (path === undefined) return [];
  const known = knownSchema.parse(JSON.parse(await readFile(path, "utf8")));
  return known
    .filter((one) => one.oracle === oracle)
    .map(({ law, start, actions }) => ({ law, start, actions }));
}

export function knownLawsOf(
  env: Readonly<Record<string, string | undefined>>,
): string[] {
  return (env.VERDIKT_ORACLE_KNOWN_LAWS ?? "")
    .split(",")
    .filter((law) => law !== "");
}

const calls = new Map<string, number>();

export function isAskedSuite(suite: string): boolean {
  const call = (calls.get(suite) ?? 0) + 1;
  calls.set(suite, call);
  const asked = process.env.VERDIKT_ORACLE_SUITE;
  return asked === undefined || Number(asked) === call;
}
