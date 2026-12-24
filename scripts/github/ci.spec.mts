import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";

import { parse } from "yaml";

import { BLOCKING_JOBS } from "../ci/ci-ok.mts";
import { HEAVY_JOBS, MACOS_JOB } from "../ci/plan.mts";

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
  if?: string;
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

type PlayedStep = {
  action: string;
  id: string;
  gh: string;
  env: Record<string, string>;
};

function playStep({ action, id, gh, env }: PlayedStep): { output: string } {
  const config: { runs: { steps: StepConfig[] } } = parse(
    read(`.github/actions/${action}/action.yml`),
  );
  const script = config.runs.steps.find((step) => step.id === id)?.run;
  assert.ok(script);
  const folder = mkdtempSync(join(tmpdir(), "ci-step-"));
  try {
    const output = join(folder, "output");
    writeFileSync(output, "");
    writeFileSync(join(folder, "gh"), `#!/bin/sh\n${gh}\n`, { mode: 0o755 });
    const run = spawnSync("bash", ["-eo", "pipefail", "-c", script], {
      encoding: "utf8",
      env: {
        PATH: [folder, process.env.PATH].join(delimiter),
        GITHUB_REPOSITORY: "acme/app",
        GITHUB_OUTPUT: output,
        ...env,
      },
    });
    assert.equal(run.status, 0, run.stderr);
    return { output: readFileSync(output, "utf8").trim() };
  } finally {
    rmSync(folder, { recursive: true });
  }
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

test("each job the plan may leave out waits for it and reads its answer", () => {
  for (const name of [...HEAVY_JOBS, MACOS_JOB]) {
    const { needs, if: condition } = job(name);

    assert.deepEqual(needs, ["plan"]);
    assert.equal(
      condition,
      `\${{ !contains(fromJSON(needs.plan.outputs.skip), '${name}') }}`,
    );
  }
});

test("the lint never waits for the plan", () => {
  assert.equal(job("lint").needs, undefined);
});

for (const name of [MACOS_JOB, "perf"]) {
  test(`${name} does nothing once a newer commit replaced its own`, () => {
    const { steps = [] } = job(name);
    const asks = steps.findIndex((step) => step.id === "latest");
    const works = steps.slice(asks + 1);

    assert.equal(asks, 1);
    assert.ok(works.length > 0);
    for (const step of works) {
      assert.match(
        step.if ?? "",
        /steps\.latest\.outputs\.replaced != 'true' \}\}$/u,
        step.run ?? step.uses,
      );
    }
  });
}

test("a run whose macOS job was replaced has no ci-ok, on a push only", () => {
  assert.match(
    job("ci-ok").if ?? "",
    /&& !\(github\.event_name == 'push' && needs\.e2e-macos\.outputs\.replaced == 'true'\) \}\}$/u,
  );
});

function replaced(event: string, answer: string | null): string {
  const { output } = playStep({
    action: "latest-commit",
    id: "compare",
    gh: answer === null ? "exit 1" : `echo ${answer}`,
    env: {
      GITHUB_EVENT_NAME: event,
      GITHUB_REF_NAME: "main",
      GITHUB_SHA: "58d23e0b",
    },
  });
  return output;
}

test("only a push that main has moved past is replaced", () => {
  assert.equal(replaced("push", "ahead"), "replaced=true");
  assert.equal(replaced("push", "identical"), "replaced=false");
  assert.equal(replaced("push", "behind"), "replaced=false");
  assert.equal(replaced("push", null), "replaced=false");
  assert.equal(replaced("pull_request", "ahead"), "replaced=false");
  assert.equal(replaced("workflow_dispatch", "ahead"), "replaced=false");
});

function savesStore(caches: string[] | null): string {
  const listed = (caches ?? []).join("\n");
  return playStep({
    action: "setup",
    id: "store",
    gh: caches === null ? "exit 1" : `cat <<'EOF'\n${listed}\nEOF`,
    env: {
      RUNNER_OS: "Linux",
      RUNNER_ARCH: "X64",
      GITHUB_REF: "refs/pull/7/merge",
      DEFAULT_REF: "refs/heads/main",
      LOCKFILE,
    },
  }).output;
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
