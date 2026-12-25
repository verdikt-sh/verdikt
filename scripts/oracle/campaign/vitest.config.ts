import { defineConfig } from "vitest/config";

import { isolatedVitest } from "../../test-env/vitest-options.mts";
import { loadVitestConfig, vitestConfigOf } from "../package-vitest.mts";

export default defineConfig(async () => {
  const config = await loadVitestConfig(vitestConfigOf(process.cwd()));
  return {
    ...config,
    test: {
      ...isolatedVitest(),
      ...config.test,
      chaiConfig: { truncateThreshold: 0 },
    },
  };
});
