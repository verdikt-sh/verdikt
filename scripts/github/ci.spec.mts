import assert from "node:assert/strict";
import { test } from "node:test";

import { parse } from "yaml";

import { BLOCKING_JOBS } from "../ci/ci-ok.mts";
import { HEAVY_JOBS, MACOS_JOB } from "../ci/plan.mts";
import { MACOS_CLOSINGS } from "../ci/stranded.mts";
import { playStep, readRepoFile, type StepConfig } from "./play-step.mts";

type StrategyConfig = {
  "fail-fast"?: boolean;
  matrix?: Record<string, number[]>;
};

type JobConfig = {
  name?: string;
  if?: string;
  needs?: string[];
  "runs-on"?: string;
  strategy?: StrategyConfig;
  env?: Record<string, string>;
  steps?: StepConfig[];
};

const MACOS_GATE = "macos-gate";
const JOBS_THAT_NEVER_BLOCK = ["adr", "adr-fix", MACOS_GATE];

const SHARD = "--shard=${{ matrix.part }}/${{ strategy.job-total }}";
const LOCKFILE = "2b56b89f";

function jobs(file = "ci"): Record<string, JobConfig> {
  const workflow: { jobs: Record<string, JobConfig> } = parse(
    readRepoFile(`.github/workflows/${file}.yml`),
  );
  return workflow.jobs;
}

function job(name: string, file = "ci"): JobConfig {
  const found = jobs(file)[name];
  assert.ok(found, `${file}.yml has no job ${name}`);
  return found;
}

type PlayedAction = {
  action: string;
  id: string;
  gh: string;
  env: Record<string, string>;
};

function playAction({ action, id, gh, env }: PlayedAction): string {
  const config: { runs: { steps: StepConfig[] } } = parse(
    readRepoFile(`.github/actions/${action}/action.yml`),
  );
  const script = config.runs.steps.find((step) => step.id === id)?.run ?? "";
  const { status, output, stdout } = playStep({ script, gh, env });
  assert.equal(status, 0, stdout);
  return output;
}

test("ci-ok waits for every blocking job, and every other job is known not to block", () => {
  const names = Object.keys(jobs()).filter((name) => name !== "ci-ok");

  assert.deepEqual(
    job("ci-ok").needs?.toSorted(),
    [...BLOCKING_JOBS, MACOS_GATE].toSorted(),
  );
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

test("the specs of Linux's own code paths run in the last part of the end-to-end core", () => {
  const { strategy, steps = [] } = job("e2e");
  const [linux, ...others] = steps.filter((step) =>
    step.run?.includes("--grep @linux"),
  );
  const part = /matrix\.part == (\d+)/u.exec(linux?.if ?? "")?.[1];

  assert.deepEqual(others, []);
  assert.equal(Number(part), strategy?.matrix?.part?.at(-1));
});

test("the unit tests take every core of the runner, on Linux and on macOS", () => {
  const linux = job("unit");
  const macos = job(MACOS_JOB).steps?.find((step) =>
    step.run?.includes("turbo run test "),
  );

  assert.equal(linux.env?.VERDIKT_TEST_MAX_WORKERS, "100%");
  assert.equal(macos?.env?.VERDIKT_TEST_MAX_WORKERS, "100%");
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
    const isMacos = name === MACOS_JOB;
    const gated = isMacos
      ? ` && needs.${MACOS_GATE}.outputs.no-runner != 'true'`
      : "";

    assert.deepEqual(needs, isMacos ? ["plan", MACOS_GATE] : ["plan"]);
    assert.equal(
      condition,
      `\${{ !contains(fromJSON(needs.plan.outputs.skip), '${name}')${gated} }}`,
    );
  }
});

test("the lint never waits for the plan", () => {
  assert.equal(job("lint").needs, undefined);
});

test("the macOS job does nothing once a newer commit replaced its own", () => {
  const { steps = [] } = job(MACOS_JOB);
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

const GIVEN_UP =
  "github.run_attempt > 1 && github.triggering_actor == 'github-actions[bot]' && github.ref == 'refs/heads/main'";

for (const [file, workflow, gate, macos] of [
  ["ci", "CI", MACOS_GATE, MACOS_JOB],
  ["performance", "Performance", "gate", "perf"],
] as const) {
  test(`${file}.yml gives up on its macOS job only on main, when the workflow's own bot runs its gate again`, () => {
    const { name, needs, steps = [] } = job(gate, file);
    const step = steps.find(({ id }) => id === "gate");
    const closing = MACOS_CLOSINGS[workflow];

    assert.equal(needs, undefined);
    assert.equal(step?.env?.NO_RUNNER, `\${{ ${GIVEN_UP} }}`);
    assert.equal(name, closing?.gate);
    assert.ok(job(macos, file).needs?.includes(gate));
    assert.equal(job(macos, file).name, closing?.job);
  });
}

function playGate(noRunner: string): string {
  const script =
    job(MACOS_GATE).steps?.find(({ id }) => id === "gate")?.run ?? "";
  const { status, output, summary, stdout } = playStep({
    script,
    gh: "exit 1",
    env: {
      NO_RUNNER: noRunner,
      GITHUB_SHA: "58d23e0b",
    },
  });
  assert.equal(status, 0, stdout);
  return `${output}\n${summary}`;
}

test("a run that gave up names the job that did not run, and says it is not verified", () => {
  const given = playGate("true");

  assert.match(given, /^no-runner=true$/mu);
  assert.match(given, /'end-to-end macOS'.*did not run.*NOT verified/u);
  assert.equal(playGate("false").trim(), "no-runner=false");
});

test("a run whose macOS job was replaced or got no runner has no ci-ok", () => {
  assert.match(
    job("ci-ok").if ?? "",
    /&& needs\.macos-gate\.outputs\.no-runner != 'true' && !\(github\.event_name == 'push' && needs\.e2e-macos\.outputs\.replaced == 'true'\) \}\}$/u,
  );
});

function replaced(event: string, answer: string | null): string {
  return playAction({
    action: "latest-commit",
    id: "compare",
    gh: answer === null ? "exit 1" : `echo ${answer}`,
    env: {
      GITHUB_EVENT_NAME: event,
      GITHUB_REF_NAME: "main",
      GITHUB_SHA: "58d23e0b",
    },
  });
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
  return playAction({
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
  });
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

test("ci-ok asks for a verified release on release-please's branch only, whatever started the run", () => {
  const step = job("ci-ok").steps?.find((candidate) =>
    candidate.run?.includes("release-verdict.mts"),
  );

  assert.equal(
    step?.if,
    "${{ !cancelled() && !inputs.verifying && startsWith(github.head_ref || github.ref_name, 'release-please--') }}",
  );
});
