import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { superviseChild } from "../../../scripts/dev/supervise.mts";
import { DEFAULT_WEB_URL } from "../src/main/renderer-source.js";

const appDir = fileURLToPath(new URL("..", import.meta.url));
const electron: unknown = createRequire(import.meta.url)("electron");
if (typeof electron !== "string") {
  throw new Error("cannot resolve the Electron binary");
}

function run(command: string, args: string[]): void {
  const result = spawnSync(command, args, { cwd: appDir, stdio: "inherit" });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run("pnpm", ["--filter", "@repo/host", "run", "build"]);
run("pnpm", ["--filter", "@repo/cli", "run", "build"]);
run("pnpm", ["run", "build"]);

const env = { ...process.env };
env.VERDIKT_WEB_URL ??= DEFAULT_WEB_URL;
env.VERDIKT_SHELL_ENV = "skip";

const child = spawn(electron, [appDir], { cwd: appDir, env, stdio: "inherit" });
superviseChild(child);
