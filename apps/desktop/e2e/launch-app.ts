import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import {
  _electron as electron,
  type ElectronApplication,
  expect,
  test,
} from "@playwright/test";

import {
  isolatedTestEnv,
  prepareTestHome,
} from "../../../scripts/test-env/isolated-env.mts";
import { attachAppEvidence } from "./failure-evidence.js";
import { fakeClaudeEnv, installFakeClaude } from "./fake-claude.js";
import { putFakeGhFirst } from "./fake-gh.js";
import { shadowLinuxApps } from "./fake-open.js";
import { withoutInstalledAgents } from "./fake-program.js";
import { killProcessGroup, recordLaunch } from "./launched-processes.js";
import { annotateMachineLoad } from "./machine-load.js";
import { type SeedCostsInput, seedCosts } from "./seed-costs.js";
import { SEED_DATABASE, type SeedTaskInput, seedTasks } from "./seed-tasks.js";

export const appDir = fileURLToPath(new URL("..", import.meta.url));

export const PACKAGED_TAG = "@packaged";

export const TIMING_TAG = "@timing";

export const MACOS_TAG = "@macos";

export const LINUX_TAG = "@linux";

export function packagedResources(): string {
  const executable = process.env.VERDIKT_E2E_EXECUTABLE;
  if (executable === undefined) {
    throw new Error("only a packaged app has a Resources directory");
  }
  return join(dirname(executable), "..", "Resources");
}

const CLOSE_TIMEOUT_MS = 10_000;
const NO_KEYCHAIN =
  process.platform === "linux"
    ? "--password-store=basic"
    : "--use-mock-keychain";

const SECOND_INSTANCE_TIMEOUT_MS = 30_000;

export type TestHome = ReturnType<typeof prepareTestHome>;

export type LaunchOptions = {
  env?: Record<string, string>;
  args?: string[];
  followSystemTheme?: boolean;
  home?: TestHome;
  seed?: readonly SeedTaskInput[];
  costs?: SeedCostsInput;
};

function appEnv(
  userData: string,
  testHome: TestHome,
  options: LaunchOptions,
): Record<string, string> {
  const env = isolatedTestEnv(process.env, testHome);
  delete env.VERDIKT_WEB_URL;
  env.VERDIKT_USER_DATA_DIR = userData;
  env.VERDIKT_INACTIVE = "1";
  env.VERDIKT_SHELL_ENV = "skip";
  env.VERDIKT_FIRST_LAUNCH = "skip";
  if (process.env.VERDIKT_TEST_REAL_AGENT !== "1") {
    const beside = dirname(userData);
    Object.assign(
      env,
      fakeClaudeEnv(
        installFakeClaude(
          join(beside, "default-fake-claude"),
          join(beside, "agents.ndjson"),
        ),
        "echo",
        env.PATH ?? "",
      ),
    );
  }
  Object.assign(env, options.env);
  if (process.env.VERDIKT_TEST_REAL_AGENT !== "1") {
    env.PATH = withoutInstalledAgents(env.PATH ?? "");
  }
  shadowLinuxApps(dirname(userData), env);
  putFakeGhFirst(userData, env);
  return env;
}

function appArgs(options: LaunchOptions): string[] {
  const packaged = process.env.VERDIKT_E2E_EXECUTABLE !== undefined;
  return [NO_KEYCHAIN, ...(packaged ? [] : [appDir]), ...(options.args ?? [])];
}

function electronBinary(): string {
  const packaged = process.env.VERDIKT_E2E_EXECUTABLE;
  if (packaged !== undefined) {
    return packaged;
  }
  const path: unknown = createRequire(import.meta.url)("electron");
  if (typeof path !== "string") {
    throw new TypeError("the electron package did not name its binary");
  }
  return path;
}

async function launchApp(
  userData: string,
  testHome: { home: string; bin: string },
  options: LaunchOptions,
): Promise<ElectronApplication> {
  const executablePath = process.env.VERDIKT_E2E_EXECUTABLE;
  return electron.launch({
    ...(executablePath ? { executablePath } : {}),
    args: appArgs(options),
    cwd: appDir,
    env: appEnv(userData, testHome, options),
    ...(options.followSystemTheme === true ? { colorScheme: null } : {}),
  });
}

async function closeConfirmingQuit(app: ElectronApplication): Promise<void> {
  const window = app.windows()[0];
  if (window !== undefined) {
    void window
      .getByRole("dialog", { name: "Quit Verdikt" })
      .getByRole("button", { name: /^Quit/u })
      .click({ timeout: CLOSE_TIMEOUT_MS })
      .catch(() => null);
  }
  await Promise.race([app.close().catch(() => null), sleep(CLOSE_TIMEOUT_MS)]);
}

let migrated: Promise<string> | null = null;

async function migrateOnce(): Promise<string> {
  const userData = join(
    test.info().project.outputDir,
    `migrated-${String(process.pid)}`,
  );
  await withApp(userData, async (app) => {
    const page = await app.firstWindow();
    await expect(
      page.getByRole("heading", { name: "What are we working on?" }),
    ).toBeVisible();
  });
  const database = new DatabaseSync(join(userData, SEED_DATABASE));
  try {
    database.exec("pragma wal_checkpoint(truncate)");
  } finally {
    database.close();
  }
  return join(userData, SEED_DATABASE);
}

async function seedBeforeLaunch(
  userData: string,
  seed: readonly SeedTaskInput[],
): Promise<void> {
  if (!existsSync(join(userData, SEED_DATABASE))) {
    migrated ??= migrateOnce().catch((error: unknown) => {
      migrated = null;
      throw error;
    });
    const database = await migrated;
    mkdirSync(userData, { recursive: true });
    copyFileSync(database, join(userData, SEED_DATABASE));
  }
  seedTasks(userData, seed);
}

export async function withApp<T>(
  userData: string,
  use: (app: ElectronApplication) => Promise<T>,
  options: LaunchOptions = {},
): Promise<T> {
  if (options.seed !== undefined) {
    await seedBeforeLaunch(userData, options.seed);
    if (options.costs !== undefined) {
      seedCosts(userData, options.costs);
    }
  }
  annotateMachineLoad();
  const testHome = options.home ?? prepareTestHome();
  const app = await launchApp(userData, testHome, options);
  const pid = app.process().pid;
  if (pid !== undefined) recordLaunch(pid);
  try {
    return await use(app);
  } catch (error) {
    await attachAppEvidence(app, userData);
    throw error;
  } finally {
    await closeConfirmingQuit(app);
    if (pid !== undefined) await killProcessGroup(pid);
    if (options.home === undefined) {
      rmSync(testHome.home, { recursive: true, force: true });
    }
  }
}

export async function runSecondInstance(
  userData: string,
  options: LaunchOptions = {},
): Promise<number | null> {
  const testHome = prepareTestHome();
  const child = spawn(electronBinary(), appArgs(options), {
    cwd: appDir,
    env: appEnv(userData, testHome, options),
    detached: true,
    stdio: "ignore",
  });
  const pid = child.pid;
  if (pid !== undefined) recordLaunch(pid);
  const exited = new Promise<number | null>((resolve) => {
    child.once("exit", (code) => resolve(code));
  });
  try {
    return await Promise.race([
      exited,
      sleep(SECOND_INSTANCE_TIMEOUT_MS).then(() => {
        throw new Error("the second instance did not quit on its own");
      }),
    ]);
  } finally {
    if (pid !== undefined) await killProcessGroup(pid);
    rmSync(testHome.home, { recursive: true, force: true });
  }
}
