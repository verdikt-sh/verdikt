import { readFileSync } from "node:fs";

import { defineConfig, type Plugin } from "vitest/config";

import { parseJsonObject, stringField } from "../lib/json.mts";
import { isolatedVitest } from "../test-env/vitest-options.mts";
import { loadVitestConfig } from "./package-vitest.mts";

const PLAN_VARIABLE = "VERDIKT_MUTANT_PLAN";

function requiredField(name: string): string {
  const path = process.env[PLAN_VARIABLE];
  if (path === undefined) throw new Error(`${PLAN_VARIABLE} names no plan`);
  const plan = parseJsonObject(readFileSync(path, "utf8"), path);
  const value = stringField(plan, name);
  if (value === null) throw new Error(`The mutant plan has no ${name}`);
  return value;
}

export default defineConfig(async () => {
  const owns = requiredField("owns");
  const text = requiredField("text");
  const config = await loadVitestConfig(requiredField("config"));
  const mutant: Plugin = {
    name: "verdikt-mutant",
    enforce: "pre",
    load: (id: string) => (id.split("?")[0] === owns ? text : null),
    configureVitest: ({ defineCacheKeyGenerator }) => {
      defineCacheKeyGenerator(({ id }) =>
        id.split("?")[0] === owns ? false : null,
      );
    },
  };
  return {
    ...config,
    test: { ...isolatedVitest(), ...config.test },
    plugins: [...(config.plugins ?? []), mutant],
  };
});
