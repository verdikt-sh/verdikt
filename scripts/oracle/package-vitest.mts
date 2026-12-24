import { readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import type { ViteUserConfig } from "vitest/config";

import { isJsonObject } from "../lib/json.mts";

function isVitestModule(
  module: unknown,
): module is { default: ViteUserConfig } {
  return isJsonObject(module) && isJsonObject(module.default);
}

export function vitestConfigOf(packageDir: string): string {
  const name = readdirSync(packageDir).find((file) =>
    /^vitest\.config\.[cm]?[jt]s$/u.test(file),
  );
  if (name === undefined) throw new Error(`No Vitest config in ${packageDir}`);
  return join(packageDir, name);
}

export async function loadVitestConfig(path: string): Promise<ViteUserConfig> {
  const loaded: unknown = await import(pathToFileURL(path).href);
  if (!isVitestModule(loaded)) {
    throw new Error("The package's Vitest config exports no object");
  }
  return loaded.default;
}
