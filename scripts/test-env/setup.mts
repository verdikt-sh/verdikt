import { rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { installGuards, writableFolders } from "./guards.mts";
import { isolatedTestEnv, prepareTestHome, realHome } from "./isolated-env.mts";

declare global {
  var verdiktTestEnvPrepared: boolean | undefined;
}

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

function removeWhenStopped(home: string): void {
  const remove = (): void => {
    rmSync(home, { recursive: true, force: true });
  };
  process.on("exit", remove);
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      remove();
      if (process.listenerCount(signal) === 0) {
        process.kill(process.pid, signal);
      }
    });
  }
}

export function prepareTestEnv(): void {
  if (globalThis.verdiktTestEnvPrepared === true) return;
  globalThis.verdiktTestEnvPrepared = true;
  const { home, bin } = prepareTestHome();
  const isolated = isolatedTestEnv(process.env, { home, bin });
  for (const name of Object.keys(process.env)) {
    if (!(name in isolated)) Reflect.deleteProperty(process.env, name);
  }
  Object.assign(process.env, isolated);
  removeWhenStopped(home);
  installGuards({
    home: realHome(),
    allowed: writableFolders(REPO_ROOT, process.env),
  });
}

prepareTestEnv();
