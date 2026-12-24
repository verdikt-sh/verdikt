import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";

import { parse } from "yaml";

import { BLOCKING_JOBS } from "../ci/ci-ok.mts";

type StepConfig = {
  id?: string;
  if?: string;
  run?: string;
  uses?: string;
  with?: Record<string, string>;
};

type StrategyConfig = {
  "fail-fast"?: boolean;
  matrix?: Record<string, number[]>;
};

type JobConfig = {
  needs?: string[];
  "runs-on"?: string;
  strategy?: StrategyConfig;
  steps?: StepConfig[];
};

const JOBS_THAT_NEVER_BLOCK = [
  "adr",
  "adr-fix",
  "size",
  "perf",
  "perf-report",
  "perf-record",
];

const SHARD = "--shard=${{ matrix.part }}/${{ strategy.job-total }}";
const LOCKFILE = "2b56b89f";

function read(path: string): string {
  return readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
}

function jobs(): Record<string, JobConfig> {
  const workflow: { jobs: Record<string, JobConfig> } = parse(
    read(".github/workflows/ci.yml"),
  );
  return workflow.jobs;
}

function job(name: string): JobConfig {
  const found = jobs()[name];
  assert.ok(found, `ci.yml has no job ${name}`);
  return found;
}

test("ci-ok waits for every blocking job, and every other job is known not to block", () => {
  const names = Object.keys(jobs()).filter((name) => name !== "ci-ok");

  assert.deepEqual(job("ci-ok").needs?.toSorted(), BLOCKING_JOBS.toSorted());
  assert.deepEqual(
    names.toSorted(),
    [...BLOCKING_JOBS, ...JOBS_THAT_NEVER_BLOCK].toSorted(),
  );
});

for (const [name, command] of [
  ["unit", "pnpm test"],
  ["e2e", "xvfb-run --auto-servernum pnpm test:e2e"],
] as const) {
  test(`${name} runs each of its parts once, and lets the others finish when one fails`, () => {
    const { strategy, steps = [] } = job(name);
    const parts = strategy?.matrix?.part ?? [];

    assert.ok(parts.length > 1);
    assert.deepEqual(
      parts,
      parts.map((_, index) => index + 1),
    );
    assert.deepEqual(Object.keys(strategy?.matrix ?? {}), ["part"]);
    assert.equal(strategy?.["fail-fast"], false);
    assert.equal(
      steps.filter((step) => step.run === `${command} ${SHARD}`).length,
      1,
    );
  });
}

test("the specs of Linux's own code paths run in one part of the end-to-end core", () => {
  const { strategy, steps = [] } = job("e2e");
  const [linux, ...others] = steps.filter((step) =>
    step.run?.includes("--grep @linux"),
  );
  const part = /matrix\.part == (\d+)/u.exec(linux?.if ?? "")?.[1];

  assert.deepEqual(others, []);
  assert.ok(strategy?.matrix?.part?.includes(Number(part)));
});

test("one job per platform saves the pnpm store", () => {
  const savers = Object.values(jobs()).filter((config) =>
    config.steps?.some((step) => step.with?.["save-pnpm-store"] === "true"),
  );
  const platforms = savers.map((config) => config["runs-on"] ?? "");

  assert.deepEqual(platforms.toSorted(), ["macos-15", "ubuntu-24.04"]);
});

function savesStore(caches: string[] | null): string {
  const action: { runs: { steps: StepConfig[] } } = parse(
    read(".github/actions/setup/action.yml"),
  );
  const lookup = action.runs.steps.find((step) => step.id === "store")?.run;
  assert.ok(lookup);
  const folder = mkdtempSync(join(tmpdir(), "ci-store-"));
  try {
    const listed = join(folder, "listed");
    const output = join(folder, "output");
    writeFileSync(listed, (caches ?? []).map((line) => `${line}\n`).join(""));
    writeFileSync(output, "");
    writeFileSync(
      join(folder, "gh"),
      caches === null ? "#!/bin/sh\nexit 1\n" : `#!/bin/sh\ncat "${listed}"\n`,
      { mode: 0o755 },
    );
    const run = spawnSync("bash", ["-eo", "pipefail", "-c", lookup], {
      encoding: "utf8",
      env: {
        PATH: [folder, process.env.PATH].join(delimiter),
        RUNNER_OS: "Linux",
        RUNNER_ARCH: "X64",
        GITHUB_REPOSITORY: "acme/app",
        GITHUB_REF: "refs/pull/7/merge",
        GITHUB_OUTPUT: output,
        DEFAULT_REF: "refs/heads/main",
        LOCKFILE,
      },
    });
    assert.equal(run.status, 0, run.stderr);
    return readFileSync(output, "utf8").trim();
  } finally {
    rmSync(folder, { recursive: true });
  }
}

test("the pnpm store is saved only when no cache this run can read holds it", () => {
  const key = `pnpm-cache-Linux-x64-rt-${LOCKFILE}-rt-51533902195-1-uuid`;
  const other = "pnpm-cache-Linux-x64-rt-31f61dbc-rt-51533902195-1-uuid";

  assert.equal(savesStore([]), "save=true");
  assert.equal(savesStore([`refs/heads/main\t${other}`]), "save=true");
  assert.equal(savesStore([`refs/pull/8/merge\t${key}`]), "save=true");
  assert.equal(savesStore([`refs/heads/main\t${key}`]), "save=false");
  assert.equal(savesStore([`refs/pull/7/merge\t${key}`]), "save=false");
});

test("the pnpm store is saved when the caches cannot be listed", () => {
  assert.equal(savesStore(null), "save=true");
});
