import { fileURLToPath } from "node:url";

import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { cn as cnTables } from "cn/vite";
import { defineConfig } from "vitest/config";

import { isolatedVitest } from "../../scripts/test-env/vitest-options.mts";
import { cnTablesOptions } from "./cn-tables.mts";

const APP_SOURCE = fileURLToPath(new URL("src/", import.meta.url));
const SCRIPT = /\.[jt]sx?$/;
const FONT = /\.woff2?$/;

function isAppSource(id: string | undefined): boolean {
  const [path = ""] = (id ?? "").split("?");
  return path.startsWith(APP_SOURCE) && SCRIPT.test(path);
}

export default defineConfig({
  plugins: [
    tanstackRouter({ target: "react" }),
    react(),
    babel({ include: [isAppSource], presets: [reactCompilerPreset()] }),
    tailwindcss(),
    cnTables(cnTablesOptions),
  ],
  resolve: {
    alias: { "~": fileURLToPath(new URL("src", import.meta.url)) },
  },
  server: {
    port: Number(process.env.VERDIKT_WEB_PORT) || 5173,
    strictPort: true,
  },
  worker: { format: "es" },
  build: {
    manifest: true,
    sourcemap: "hidden",
    assetsInlineLimit: (filePath) => (FONT.test(filePath) ? false : undefined),
  },
  test: {
    ...isolatedVitest(),
    fsModuleCachePath: fileURLToPath(
      new URL("node_modules/.vitest-cache", import.meta.url),
    ),
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          include: ["src/**/*.spec.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "page",
          environment: "jsdom",
          include: ["src/**/*.spec.tsx"],
          setupFiles: [
            fileURLToPath(new URL("vitest.setup.ts", import.meta.url)),
          ],
        },
      },
    ],
  },
});
