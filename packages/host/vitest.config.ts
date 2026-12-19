import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

import {
  isolatedVitest,
  testSuites,
} from "../../scripts/test-env/vitest-options.mts";

export default defineConfig({
  resolve: {
    conditions: ["source"],
  },
  ssr: {
    resolve: {
      conditions: ["source"],
    },
  },
  test: {
    ...isolatedVitest(["reflect-metadata"]),
    fsModuleCachePath: fileURLToPath(
      new URL("node_modules/.vitest-cache", import.meta.url),
    ),
    ...testSuites({
      unit: ["src/**/*.spec.ts", "scripts/**/*.spec.ts"],
      integration: [
        "src/main.spec.ts",
        "src/process-lifecycle.spec.ts",
        "src/pty-process.spec.ts",
      ],
      perf: ["src/**/*.perf.spec.ts"],
    }),
    environment: "node",
    server: { deps: { inline: [/@modelcontextprotocol/, /eventsource/] } },
    globalSetup: ["test/vitest.global-setup.ts"],
  },
});
