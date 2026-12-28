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
        find: /^@repo\/cli\/(.*)$/,
        replacement: `${resolve(root, "src")}/$1`,
      },
    ],
  },
  test: {
    ...isolatedVitest(),
    fsModuleCachePath: fileURLToPath(
      new URL("node_modules/.vitest-cache", import.meta.url),
    ),
    ...testSuites({
      unit: ["src/**/*.spec.ts"],
    }),
  },
});
