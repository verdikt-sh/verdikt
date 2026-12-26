import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

import {
  isolatedVitest,
  testSuites,
} from "../../scripts/test-env/vitest-options.mts";

const root = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@repo\/core\/(.*)$/,
        replacement: `${resolve(root, "src")}/$1`,
      },
      {
        find: /^@repo\/logging\/(.*)$/,
        replacement: `${resolve(root, "../logging/src")}/$1`,
      },
      {
        find: /^@repo\/db\/(.*)$/,
        replacement: `${resolve(root, "../db/src")}/$1`,
      },
    ],
  },
  test: {
    ...isolatedVitest(["reflect-metadata"]),
    fsModuleCachePath: fileURLToPath(
      new URL("node_modules/.vitest-cache", import.meta.url),
    ),
    ...testSuites({
      unit: ["src/**/*.spec.ts"],
      integration: [
        "src/modules/database/database.service.spec.ts",
        "src/test-utils/engine-differences.spec.ts",
        "src/test-utils/postgres.container.spec.ts",
        "src/test-utils/synced-schema.spec.ts",
      ],
      perf: ["src/**/*.perf.spec.ts"],
      oracle: ["src/**/*.oracle.spec.ts"],
      alsoOnIntegration: {
        name: "repositories",
        include: ["src/**/*.repository.spec.ts"],
        env: { VERDIKT_TEST_DATABASE: "postgres" },
      },
    }),
    hookTimeout: 120_000,
    testTimeout: 60_000,
  },
});
