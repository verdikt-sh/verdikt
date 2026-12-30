import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/**/*.ts", "!src/**/*.spec.ts", "!src/test-utils/**"],
  unbundle: true,
  format: "esm",
  platform: "node",
  fixedExtension: false,
  dts: false,
  sourcemap: true,
  clean: true,
  deps: { alwaysBundle: ["@repo/sdk/exception-code-list"] },
});
