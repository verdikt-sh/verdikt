import { describe, expect, it } from "vitest";

import { keepShippedVariables } from "./launch-environment.js";

function launchedWith(): NodeJS.ProcessEnv {
  return {
    HOME: "/Users/someone",
    PATH: "/usr/bin:/bin",
    VERDIKT_TEST_HOME: "/tmp/home",
    VERDIKT_USER_DATA_DIR: "/tmp/data",
    VERDIKT_WEB_URL: "http://localhost:5173",
    VERDIKT_HOST_ADAPTERS: "fake",
    VERDIKT_TEST_SERVER: "1",
    VERDIKT_ORGANIZATION_PLUGIN_ORIGIN: "file:///tmp/plugins",
    VERDIKT_DISABLE_UPDATES: "1",
    VERDIKT_SHELL_ENV: "read",
  };
}

describe("keepShippedVariables", () => {
  it.each(["stable", "beta"] as const)(
    "keeps, in the %s app, only the Verdikt variables a user may set",
    (channel) => {
      const env = launchedWith();

      keepShippedVariables(env, channel);

      expect(env).toEqual({
        HOME: "/Users/someone",
        PATH: "/usr/bin:/bin",
        VERDIKT_DISABLE_UPDATES: "1",
        VERDIKT_SHELL_ENV: "read",
      });
    },
  );

  it.each(["dev", "test"] as const)(
    "keeps every variable in the %s app",
    (channel) => {
      const env = launchedWith();

      keepShippedVariables(env, channel);

      expect(env).toEqual(launchedWith());
    },
  );
});
