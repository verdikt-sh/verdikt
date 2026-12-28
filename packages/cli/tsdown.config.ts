import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { verdikt: "src/main.ts" },
  format: "cjs",
  platform: "node",
  target: "node24",
  outDir: "dist",
  outExtensions: () => ({ js: ".cjs" }),
  clean: true,
  hash: false,
  dts: false,
  minify: true,
  sourcemap: "hidden",
  treeshake: true,
  inputOptions: {
    resolve: { conditionNames: ["source"] },
  },
  deps: { alwaysBundle: [/.*/] },
});
