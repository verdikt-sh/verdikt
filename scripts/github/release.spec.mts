import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { parse } from "yaml";

type StepConfig = { name?: string; id?: string; run?: string };

type JobConfig = { steps?: StepConfig[] };

type Workflow = { jobs: Record<string, JobConfig> };

type Reader = { job: string; step: string | null; secrets: string[] };

const WORKFLOW = new URL(
  "../../.github/workflows/release.yml",
  import.meta.url,
);

const SECRET_VALUE = /secrets\.([A-Z0-9_]+)\b(?!\s*!=\s*'')/gu;

const SIGNED_PACKAGING = "Package the app, signed";

function workflow(): Workflow {
  return parse(readFileSync(WORKFLOW, "utf8"));
}

function secretsReadBy(config: unknown): string[] {
  const text = JSON.stringify(config);
  const names = [...text.matchAll(SECRET_VALUE)].map(([, name]) => name ?? "");
  return [...new Set(names)].toSorted();
}

function named(step: StepConfig): string {
  return step.name ?? step.id ?? step.run ?? "";
}

function readers(): Reader[] {
  return Object.entries(workflow().jobs).flatMap(([job, config]) => {
    const { steps = [], ...rest } = config;
    const ofJob: Reader = { job, step: null, secrets: secretsReadBy(rest) };
    const ofSteps = steps.map((step) => ({
      job,
      step: named(step),
      secrets: secretsReadBy(step),
    }));
    return [ofJob, ...ofSteps].filter((reader) => reader.secrets.length > 0);
  });
}

function desktopSteps(): StepConfig[] {
  return workflow().jobs.desktop?.steps ?? [];
}

test("only the signed packaging step reads the signing secrets", () => {
  assert.deepEqual(readers(), [
    {
      job: "desktop",
      step: SIGNED_PACKAGING,
      secrets: [
        "APPLE_API_ISSUER",
        "APPLE_API_KEY_ID",
        "APPLE_API_KEY_P8",
        "CSC_KEY_PASSWORD",
        "CSC_LINK",
      ],
    },
  ]);
});

test("the signed packaging step builds nothing and keeps nothing for the next steps", () => {
  const run =
    desktopSteps().find((step) => named(step) === SIGNED_PACKAGING)?.run ?? "";

  assert.match(run, /pnpm --filter desktop pack:release/u);
  assert.doesNotMatch(run, /build:release|GITHUB_ENV|GITHUB_OUTPUT/u);
  assert.match(run, /trap 'rm -f "\$key"' EXIT/u);
});

test("the app is built before it is packaged", () => {
  const runs = desktopSteps().map((step) => step.run ?? "");
  const build = runs.indexOf("pnpm --filter desktop build:release");
  const packs = runs.flatMap((run, index) =>
    run.includes("pack:release") ? [index] : [],
  );

  assert.ok(build >= 0);
  assert.equal(packs.length, 2);
  assert.ok(packs.every((index) => index > build));
});
