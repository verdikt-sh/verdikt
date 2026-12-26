import { defineConfig, devices } from "@playwright/test";

import { allowedTestVariables } from "../../scripts/test-env/isolated-env.mts";

process.env = allowedTestVariables(process.env);
process.env.VERDIKT_E2E_RUN ??= new Date().toISOString().replaceAll(":", "-");

const PORT = Number(process.env.E2E_PORT) || 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const PERF_SPECS = /perf\.spec\.ts$/u;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: true,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  outputDir: `test-results/${process.env.VERDIKT_E2E_RUN}`,
  preserveOutput: "failures-only",
  projects: [
    {
      name: "chromium",
      testIgnore: PERF_SPECS,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "perf",
      testMatch: PERF_SPECS,
      retries: 0,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
  webServer: {
    command: `pnpm run preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
