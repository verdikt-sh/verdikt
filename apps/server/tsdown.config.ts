import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/main.ts", "src/cli.ts", "src/updater.ts"],
  format: "esm",
  platform: "node",
  fixedExtension: false,
  dts: false,
  sourcemap: true,
  clean: true,
  deps: {
    alwaysBundle: [/^@repo\/server-contract\//, /^@orpc\//, /^zod(\/|$)/],
  },
});
