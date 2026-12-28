import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

import { isolatedVitest } from "../../scripts/test-env/vitest-options.mts";

export default defineConfig({
  test: {
    ...isolatedVitest(),
    fsModuleCachePath: fileURLToPath(
      new URL("node_modules/.vitest-cache", import.meta.url),
    ),
    include: ["src/**/*.spec.ts"],
    environment: "node",
  },
});
