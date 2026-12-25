import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { objectField, parseJsonObject, stringField } from "../lib/json.mts";
import { BLOCKING_JOBS } from "./ci-ok.mts";
import { HEAVY_JOBS, MACOS_JOB, skippedJobs } from "./plan.mts";

const EVERY_HEAVY_JOB = [...HEAVY_JOBS, MACOS_JOB];

function skippedFor(...files: string[]): string[] {
  return skippedJobs({ event: "pull_request", headBranch: "fix/one", files });
}

test("a change that no test reads skips every heavy job, and never the lint", () => {
  for (const file of [
    "docs/agents/testing.md",
    "docs/adr/0115-the-ci-is-the-truth-and-the-hooks-run-a-fast-subset-of-it.md",
    "README.md",
    "packages/core/src/modules/task/GLOSSARY.md",
    ".github/workflows/triage.yml",
    ".github/PULL_REQUEST_TEMPLATE.md",
    "oxlint-plugins/back/layout/core-module.js",
    "config/oxlint/base.json",
    "scripts/lint/personal-info.mts",
  ]) {
    assert.deepEqual(skippedFor(file), EVERY_HEAVY_JOB, file);
  }
  assert.ok(!EVERY_HEAVY_JOB.includes("lint"));
});

test("a file that a test, a build or the CI itself reads skips no Linux suite", () => {
  for (const file of [
    "packages/core/src/modules/task/task.service.ts",
    "packages/server-contract/src/app-link.ts",
    "apps/server/src/main.ts",
    "pnpm-lock.yaml",
    "package.json",
    "turbo.json",
    "scripts/test-env/vitest-options.mts",
    "scripts/ci/plan.mts",
    ".github/workflows/ci.yml",
    ".github/actions/setup/action.yml",
    ".github/ISSUE_TEMPLATE/bug.yml",
    ".claude/skills/report-verdikt-issue/SKILL.md",
    "docker-compose.yml",
    "a-file-nobody-has-thought-of",
  ]) {
    assert.deepEqual(skippedFor(file), [MACOS_JOB], file);
    assert.deepEqual(skippedFor("docs/roadmap.md", file), [MACOS_JOB], file);
  }
});

test("a change to the web or the desktop app alone skips the integration tests", () => {
  const skipped = ["integration", MACOS_JOB];

  assert.deepEqual(skippedFor("apps/web/src/main.tsx"), skipped);
  assert.deepEqual(
    skippedFor("apps/desktop/src/main/main.ts", "docs/roadmap.md"),
    skipped,
  );
});

test("a pull request whose files are unknown skips no Linux suite", () => {
  assert.deepEqual(skippedFor(), [MACOS_JOB]);
});

test("a push and a run by hand skip nothing", () => {
  const files = ["docs/roadmap.md"];

  for (const event of ["push", "workflow_dispatch", ""]) {
    assert.deepEqual(skippedJobs({ event, headBranch: "", files }), []);
  }
});

test("the release pull request leaves only macOS to its verification", () => {
  assert.deepEqual(
    skippedJobs({
      event: "pull_request",
      headBranch: "release-please--branches--main--components--verdikt",
      files: ["docs/roadmap.md"],
    }),
    [MACOS_JOB],
  );
});

test("every job the plan may skip is one ci-ok waits for", () => {
  assert.deepEqual(
    EVERY_HEAVY_JOB.filter((job) => !BLOCKING_JOBS.includes(job)),
    [],
  );
});

function manifests(): Map<
  string,
  { folder: string; needs: string[]; scripts: string[] }
> {
  const paths = execFileSync(
    "git",
    ["ls-files", "apps/*/package.json", "packages/*/package.json"],
    {
      encoding: "utf8",
    },
  )
    .split("\n")
    .filter((path) => path !== "" && existsSync(path));
  return new Map(
    paths.map((path) => {
      const manifest = parseJsonObject(readFileSync(path, "utf8"), path);
      return [
        stringField(manifest, "name") ?? path,
        {
          folder: path.replace("/package.json", "/"),
          needs: Object.keys({
            ...objectField(manifest, "dependencies"),
            ...objectField(manifest, "devDependencies"),
          }),
          scripts: Object.keys(objectField(manifest, "scripts")),
        },
      ];
    }),
  );
}

test("no package with integration tests depends on the web or the desktop app", () => {
  const all = manifests();
  const reached = new Set<string>();
  const visit = (name: string): void => {
    const found = all.get(name);
    if (found === undefined || reached.has(found.folder)) return;
    reached.add(found.folder);
    for (const need of found.needs) visit(need);
  };
  for (const [name, { scripts }] of all) {
    if (scripts.includes("test:integration")) visit(name);
  }

  assert.ok(reached.has("apps/server/"));
  assert.ok(!reached.has("apps/web/"));
  assert.ok(!reached.has("apps/desktop/"));
});
