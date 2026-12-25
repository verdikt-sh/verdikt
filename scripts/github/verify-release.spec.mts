import assert from "node:assert/strict";
import { test } from "node:test";

import { parse } from "yaml";

import {
  playStep,
  readRepoFile,
  type StepConfig,
  type StepResult,
} from "./play-step.mts";

type Permissions = Record<string, string>;

type TargetConfig = { platform: string; arch: string; runner: string };

type JobConfig = {
  if?: string;
  needs?: string | string[];
  uses?: string;
  environment?: string;
  permissions?: Permissions;
  strategy?: { matrix?: { channel?: unknown; target?: TargetConfig[] } };
  steps?: StepConfig[];
};

type WorkflowConfig = {
  permissions?: Permissions;
  jobs: Record<string, JobConfig>;
};

const LEVELS = ["none", "read", "write"];
const START_APP = "./.github/actions/start-app";
const HEAD = "46b61365";

function workflow(name: string): WorkflowConfig {
  return parse(readRepoFile(`.github/workflows/${name}.yml`));
}

function jobOf(name: string, job: string): JobConfig {
  const found = workflow(name).jobs[job];
  assert.ok(found, `${name}.yml has no job ${job}`);
  return found;
}

function scriptOf(name: string, step: string): string {
  const found = Object.values(workflow(name).jobs)
    .flatMap(({ steps = [] }) => steps)
    .find(({ id }) => id === step);
  return found?.run ?? "";
}

function targets(name: string, job: string): object[] {
  const listed = jobOf(name, job).strategy?.matrix?.target ?? [];
  return listed.map(({ platform, arch, runner }) => ({
    platform,
    arch,
    runner,
  }));
}

function lacking(caller: Permissions, called: WorkflowConfig): string[] {
  return Object.entries(called.jobs).flatMap(([job, config]) =>
    Object.entries(config.permissions ?? called.permissions ?? {})
      .filter(
        ([scope, level]) =>
          LEVELS.indexOf(level) > LEVELS.indexOf(caller[scope] ?? "none"),
      )
      .map(([scope, level]) => `${job}: ${scope}: ${level}`),
  );
}

test("the verification builds the apps a stable release offers, on the same runners", () => {
  const verified = targets("verify-release", "apps");

  assert.equal(verified.length, 4);
  assert.deepEqual(verified, targets("release", "desktop"));
  assert.deepEqual(
    jobOf("verify-release", "apps").strategy?.matrix?.channel,
    JSON.parse(
      /channels=(\["stable".*\])'/u.exec(scriptOf("release", "plan"))?.[1] ??
        "null",
    ),
  );
});

test("a release starts every app it packaged before it uploads anything", () => {
  const { steps = [] } = jobOf("release", "desktop");
  const starts = steps.findIndex((step) => step.uses === START_APP);
  const packs = steps.findLastIndex((step) =>
    step.run?.includes("pack:release"),
  );
  const uploads = steps.findIndex((step) =>
    step.run?.includes("gh release upload"),
  );

  assert.ok(packs >= 0 && packs < starts);
  assert.ok(starts < uploads);
  assert.equal(steps[starts]?.if, undefined);
});

test("the feed and the sums of a release wait for every app", () => {
  for (const job of ["update-feed", "checksums"]) {
    assert.ok(jobOf("release", job).needs?.includes("desktop"), job);
  }
  assert.match(
    jobOf("release", "checksums").if ?? "",
    /needs\.desktop\.result == 'success'/u,
  );
});

test("the verification never meets the signing secrets", () => {
  const { jobs } = workflow("verify-release");
  const secrets = JSON.stringify(jobs).match(/secrets\.\w+/gu);

  assert.deepEqual(secrets, ["secrets.VERDIKT_PERSONAL_INFO"]);
  for (const config of Object.values(jobs)) {
    assert.equal(config.environment, undefined);
  }
});

test("a called workflow asks for no more than its caller grants", () => {
  for (const [caller, job, called] of [
    ["verify-release", "suites", "ci"],
    ["beta", "release", "release"],
  ] as const) {
    const { uses, permissions = {} } = jobOf(caller, job);

    assert.equal(uses, `./.github/workflows/${called}.yml`);
    assert.deepEqual(lacking(permissions, workflow(called)), []);
  }
});

test("release-ok waits for every job of the verification", () => {
  const { jobs } = workflow("verify-release");
  const checked = Object.keys(jobs).filter(
    (name) => name !== "release-ok" && name !== "unblock",
  );

  assert.deepEqual(jobs["release-ok"]?.needs, checked);
  assert.match(jobs["release-ok"]?.if ?? "", /^\$\{\{ always\(\) && /u);
  assert.match(
    jobs["release-ok"]?.steps?.at(-1)?.run ?? "",
    /ci-ok\.mts --every-need$/u,
  );
});

function start(ref: string, gh: string): StepResult {
  return playStep({
    script: scriptOf("verify-release", "find"),
    gh,
    env: { GITHUB_REF_NAME: ref, GITHUB_SHA: HEAD },
  });
}

test("the verification runs on the release branch when it holds all of main", () => {
  assert.equal(start("release-please--main", "echo 0").output, "go=true");

  const behind = start("release-please--main", "echo 2");
  assert.equal(behind.status, 1);
  assert.equal(behind.output, "");
  assert.match(behind.stdout, /behind main by 2/u);

  assert.notEqual(start("release-please--main", "exit 1").status, 0);
});

test("started from another branch, it starts itself on the release branch", () => {
  const { calls, output } = start(
    "main",
    'if [ "$1" = pr ]; then echo release-please--main; fi',
  );

  assert.equal(output, "go=false");
  assert.equal(
    calls.at(-1),
    "workflow run verify-release.yml --ref release-please--main",
  );

  const none = start("main", "true");
  assert.equal(none.status, 1);
  assert.match(none.stdout, /No release pull request is open/u);
});

function unblock(gh: string): StepResult {
  return playStep({
    script: scriptOf("verify-release", "rerun"),
    gh,
    env: { GITHUB_SHA: HEAD, POLL_SECONDS: "0" },
  });
}

test("once the pull request's CI has ended, its ci-ok alone runs again", () => {
  const { status, calls } = unblock(`case "$*" in
*workflows/ci.yml/runs*)
  asked="$(grep -c workflows "$(dirname "$0")/calls")"
  if [ "$asked" = 1 ]; then exit 1; fi
  if [ "$asked" = 2 ]; then echo "7 in_progress"; else echo "7 completed"; fi ;;
*runs/7/jobs*) echo 42 ;;
esac`);

  assert.equal(status, 0);
  assert.equal(calls.length, 5);
  assert.equal(
    calls.at(-1),
    "api --method POST repos/acme/app/actions/jobs/42/rerun",
  );
});

test("a commit without a CI run is said so", () => {
  const { status, stdout } = unblock("true");

  assert.equal(status, 1);
  assert.match(stdout, /has no CI run/u);
});

function warns({
  tree = "tree1",
  verdict = "success",
}: {
  tree?: string;
  verdict?: string;
}): boolean {
  const { status, calls } = playStep({
    script: scriptOf("release", "verified"),
    gh: `case "$*" in
*commits/v1.0.0*) echo "abc tree1" ;;
*commits/abc/pulls*) echo ${HEAD} ;;
*check-runs*) echo "${verdict}" ;;
*commits/${HEAD}*) echo ${tree} ;;
*"release view"*) echo notes ;;
esac`,
    env: { TAG: "v1.0.0" },
  });
  assert.equal(status, 0);
  return calls.some((call) => call.startsWith("release edit v1.0.0"));
}

test("a stable release says so when its commit was not verified", () => {
  assert.equal(warns({}), false);
  assert.equal(warns({ verdict: "failure" }), true);
  assert.equal(warns({ verdict: "" }), true);
  assert.equal(warns({ tree: "tree2" }), true);
});
