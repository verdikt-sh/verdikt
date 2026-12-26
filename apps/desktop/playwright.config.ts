import { defineConfig } from "@playwright/test";

import { allowedTestVariables } from "../../scripts/test-env/isolated-env.mts";

process.env = allowedTestVariables(process.env);
process.env.VERDIKT_E2E_RUN ??= new Date().toISOString().replaceAll(":", "-");

const CORE_SPECS = [
  "first-launch",
  "opening",
  "new-task",
  "session-status",
  "terminal",
  "turn-off-on",
  "quit-confirm",
  "scripts",
  "reader-find",
  "comment-store",
  "archive",
  "restore-task",
  "settings",
  "server-connect",
  "sync-upload",
  "sync-pull",
  "server-live-join",
  "join",
  "server-live-team",
  "test-isolation",
].map((name) => `${name}.spec.ts`);
const BUDGET_SPECS = /-budget\.spec\.ts$/u;
const TIMING = /@timing/u;

export default defineConfig({
  forbidOnly: true,
  testDir: "e2e",
  globalSetup: "./e2e/warm-up.ts",
  globalTeardown: "./e2e/no-leftovers.ts",
  timeout: 120_000,
  expect: { timeout: 30_000 },
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 2 : 0,
  projects: [
    { name: "core", testMatch: CORE_SPECS, grepInvert: TIMING },
    { name: "behaviour", testIgnore: BUDGET_SPECS, grepInvert: TIMING },
    { name: "perf-budgets", testMatch: BUDGET_SPECS, retries: 0 },
    {
      name: "perf-timing",
      testIgnore: BUDGET_SPECS,
      grep: TIMING,
      retries: 0,
    },
  ],
  reporter: [["list"]],
  outputDir: `test-results/${process.env.VERDIKT_E2E_RUN}`,
  preserveOutput: "failures-only",
});
