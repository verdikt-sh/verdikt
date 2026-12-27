import { spawn } from "node:child_process";
import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import { parseJsonObject, stringField } from "../lib/json.mts";
import { enterQueue, needsNoTurn } from "./machine-queue.mts";

const NEEDS = "--needs";
const NEEDS_BROWSER = "--needs-browser";
const BUILT_FROM = "--built-from";
const NOT_SOURCES = new Set([
  "node_modules",
  "dist",
  "out",
  "release",
  ".turbo",
]);
const LIST = "--list";
const HELP = "--help";
const PACKAGED_EXECUTABLE = "VERDIKT_E2E_EXECUTABLE";
const RUN_BY_TURBO = "TURBO_HASH";
const RESULTS = "test-results";
const RUN_FOLDER = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z$/u;
const EARLIER_RUNS_KEPT = 5;
const SLOT_PORTS = [47_614, 47_615];

export type Invocation = {
  needs: string[];
  browsers: string[];
  sources: string[];
  args: string[];
};

export function parseInvocation(argv: readonly string[]): Invocation {
  const needs: string[] = [];
  const browsers: string[] = [];
  const sources: string[] = [];
  let index = 0;
  for (;;) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (value === undefined) break;
    if (flag === NEEDS) needs.push(value);
    else if (flag === NEEDS_BROWSER) browsers.push(value);
    else if (flag === BUILT_FROM) sources.push(value);
    else break;
    index += 2;
  }
  const rest = argv.slice(index);
  const [first, ...afterDashes] = rest;
  return {
    needs,
    browsers,
    sources,
    args: first === "--" ? afterDashes : rest,
  };
}

function packageName(appDir: string): string {
  const manifest = join(appDir, "package.json");
  return (
    stringField(
      parseJsonObject(readFileSync(manifest, "utf8"), manifest),
      "name",
    ) ?? appDir
  );
}

export function missingBuild(
  appDir: string,
  { needs, args }: Invocation,
  env: NodeJS.ProcessEnv,
): string | null {
  if (args.includes(LIST) || env[PACKAGED_EXECUTABLE] !== undefined) {
    return null;
  }
  const missing = needs.filter((path) => !existsSync(join(appDir, path)));
  if (missing.length === 0) return null;
  const name = packageName(appDir);
  return `${name}: ${missing.join(", ")} missing, so there is no build to test. Run \`pnpm test:e2e:all --filter=${name} -- <specs>\` from the root, which builds ${name} first when it changed, or build it before running this script.`;
}

export type ChangedFile = { path: string; modifiedMs: number };

export function newestFile(dir: string): ChangedFile | null {
  if (!existsSync(dir)) return null;
  let newest: ChangedFile | null = null;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (NOT_SOURCES.has(entry.name)) continue;
    const path = join(dir, entry.name);
    const candidate = entry.isDirectory()
      ? newestFile(path)
      : { path, modifiedMs: statSync(path).mtimeMs };
    if (
      candidate !== null &&
      (newest === null || candidate.modifiedMs > newest.modifiedMs)
    ) {
      newest = candidate;
    }
  }
  return newest;
}

export function staleBuild(
  appDir: string,
  { needs, sources, args }: Invocation,
  env: NodeJS.ProcessEnv,
  newest: (dir: string) => ChangedFile | null = newestFile,
): string | null {
  if (
    args.includes(LIST) ||
    env[PACKAGED_EXECUTABLE] !== undefined ||
    env[RUN_BY_TURBO] !== undefined
  ) {
    return null;
  }
  const built = needs.map((path) => statSync(join(appDir, path)).mtimeMs);
  if (built.length === 0) return null;
  const builtAt = Math.min(...built);
  const changed = sources
    .map((dir) => newest(join(appDir, dir)))
    .filter((file) => file !== null)
    .find((file) => file.modifiedMs > builtAt);
  if (changed === undefined) return null;
  const name = packageName(appDir);
  return `${name}: ${changed.path} changed after the build, so the tests would run the old code. Run \`pnpm test:e2e:all --filter=${name} -- <specs>\` from the root, which rebuilds ${name} first, or build it before running this script.`;
}

export function missingBrowsers(
  appDir: string,
  { browsers, args }: Invocation,
  executablePath: (browser: string) => string,
): string | null {
  if (args.includes(LIST)) return null;
  const missing = browsers.filter(
    (browser) => !existsSync(executablePath(browser)),
  );
  if (missing.length === 0) return null;
  return `${packageName(appDir)}: Playwright's ${missing.join(", ")} is not installed on this machine. Run \`pnpm --filter ${packageName(appDir)} exec playwright install ${missing.join(" ")}\` once.`;
}

export function browserExecutable(
  playwright: unknown,
  browser: string,
): string {
  if (typeof playwright !== "function" && typeof playwright !== "object")
    return "";
  if (playwright === null) return "";
  const type: unknown = Reflect.get(playwright, browser);
  if (typeof type !== "object" || type === null) return "";
  const read: unknown = Reflect.get(type, "executablePath");
  if (typeof read !== "function") return "";
  const path: unknown = Reflect.apply(read, type, []);
  return typeof path === "string" ? path : "";
}

export function needsSlot(
  { args }: Invocation,
  env: NodeJS.ProcessEnv,
): boolean {
  return !needsNoTurn(env) && !args.includes(LIST) && !args.includes(HELP);
}

export function removeOldRuns(
  appDir: string,
  { args }: Invocation,
  kept: number = EARLIER_RUNS_KEPT,
): void {
  const results = join(appDir, RESULTS);
  if (args.includes(LIST) || !existsSync(results)) return;
  const newestFirst = readdirSync(results, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && RUN_FOLDER.test(entry.name))
    .map((entry) => entry.name)
    .toSorted()
    .toReversed();
  for (const run of newestFirst.slice(kept)) {
    rmSync(join(results, run), { recursive: true, force: true });
  }
}

function refuse(problem: string | null): void {
  if (problem === null) return;
  console.error(problem);
  process.exit(1);
}

if (process.argv[1] === import.meta.filename) {
  const invocation = parseInvocation(process.argv.slice(2));
  const require = createRequire(join(process.cwd(), "package.json"));
  const buildProblem = (): string | null =>
    missingBuild(process.cwd(), invocation, process.env) ??
    staleBuild(process.cwd(), invocation, process.env);
  refuse(
    buildProblem() ??
      missingBrowsers(process.cwd(), invocation, (browser) => {
        const playwright: unknown = require("@playwright/test");
        return browserExecutable(playwright, browser);
      }),
  );
  if (needsSlot(invocation, process.env)) {
    await enterQueue(
      {
        folder: process.cwd(),
        command: ["playwright test", ...invocation.args].join(" "),
      },
      { ports: SLOT_PORTS },
    );
    refuse(buildProblem());
  }
  removeOldRuns(process.cwd(), invocation);
  const cli = require.resolve("@playwright/test/cli");
  const child = spawn(process.execPath, [cli, "test", ...invocation.args], {
    stdio: "inherit",
  });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => child.kill(signal));
  }
  child.on("error", (error) => {
    console.error(error.message);
    process.exit(1);
  });
  child.on("exit", (code) => process.exit(code ?? 1));
}
