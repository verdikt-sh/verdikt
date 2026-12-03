import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyLaunchOverrides,
  type LaunchApp,
  type LaunchOverrides,
} from "./launch-overrides.js";

const homes = vi.hoisted(() => ({ home: "/me", realHome: "/me" }));

vi.mock("node:os", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:os")>()),
  homedir: () => homes.home,
  userInfo: () => ({ homedir: homes.realHome }),
}));

type FakeApp = LaunchApp & {
  paths: Map<string, string>;
  logs: string | null;
  policy: string | null;
};

function fakeApp(appData: string): FakeApp {
  const fake: FakeApp = {
    paths: new Map([["appData", appData]]),
    logs: null,
    policy: null,
    getPath: (name) => fake.paths.get(name) ?? `/default/${name}`,
    setPath: (name, path) => {
      fake.paths.set(name, path);
    },
    setAppLogsPath: (path) => {
      fake.logs = path;
    },
    setActivationPolicy: (policy) => {
      fake.policy = policy;
    },
  };
  return fake;
}

describe("applyLaunchOverrides", () => {
  let root: string;
  let app: FakeApp;

  const apply = (
    env: Record<string, string>,
    {
      dev = false,
      platform = "darwin",
    }: { dev?: boolean; platform?: NodeJS.Platform } = {},
  ): LaunchOverrides =>
    applyLaunchOverrides({
      app,
      env,
      dev,
      platform,
      productName: "Verdikt-dev",
    });

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "verdikt-launch-")));
    app = fakeApp(join(root, "Application Support"));
    homes.home = "/me";
    homes.realHome = "/me";
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("leaves a packaged launch without overrides alone", () => {
    expect(apply({})).toEqual({
      problem: null,
      inactive: false,
      underTest: false,
    });
    expect(app.paths).toEqual(
      new Map([["appData", join(root, "Application Support")]]),
    );
    expect(app.logs).toBeNull();
    expect(app.policy).toBeNull();
  });

  it("gives a dev launch the channel's own data and logs", () => {
    apply({}, { dev: true });

    const userData = join(root, "Application Support", "Verdikt-dev");
    expect(app.paths.get("userData")).toBe(userData);
    expect(app.logs).toBe(join(userData, "logs"));
  });

  it("moves home and appData to the test home", () => {
    homes.home = "/tmp/h";

    apply({ VERDIKT_TEST_HOME: "/tmp/h" });

    expect(app.paths.get("home")).toBe("/tmp/h");
    expect(app.paths.get("appData")).toBe(
      join("/tmp/h", "Library", "Application Support"),
    );
  });

  it("moves appData to the test home's .config on Linux", () => {
    homes.home = "/tmp/h";

    apply({ VERDIKT_TEST_HOME: "/tmp/h" }, { platform: "linux" });

    expect(app.paths.get("appData")).toBe(join("/tmp/h", ".config"));
  });

  it("marks a launch on a test home as running under test", () => {
    homes.home = "/tmp/h";

    expect(apply({ VERDIKT_TEST_HOME: "/tmp/h" })).toMatchObject({
      problem: null,
      underTest: true,
    });
  });

  it("stops at a test home that is the real home, before it moves anything", () => {
    const launch = apply(
      { VERDIKT_TEST_HOME: "/me", VERDIKT_INACTIVE: "1" },
      { dev: true },
    );

    expect(launch.problem).toContain("real home");
    expect(app.paths).toEqual(
      new Map([["appData", join(root, "Application Support")]]),
    );
    expect(app.logs).toBeNull();
    expect(app.policy).toBeNull();
  });

  it("puts data and logs in the user data override", () => {
    const userData = join(root, "elsewhere");

    apply({ VERDIKT_USER_DATA_DIR: userData });

    expect(app.paths.get("userData")).toBe(userData);
    expect(app.logs).toBe(join(userData, "logs"));
  });

  it("stops at a shipped channel's data, before it points data or logs at it", () => {
    const launch = apply({
      VERDIKT_USER_DATA_DIR: join(root, "Application Support", "Verdikt"),
      VERDIKT_INACTIVE: "1",
    });

    expect(launch.problem).toContain("a shipped channel");
    expect(app.paths.has("userData")).toBe(false);
    expect(app.logs).toBeNull();
    expect(app.policy).toBeNull();
  });

  it("keeps an inactive launch out of the Dock on macOS", () => {
    expect(apply({ VERDIKT_INACTIVE: "1" })).toEqual({
      problem: null,
      inactive: true,
      underTest: false,
    });
    expect(app.policy).toBe("accessory");
  });

  it("keeps the activation policy elsewhere", () => {
    expect(apply({ VERDIKT_INACTIVE: "1" }, { platform: "linux" })).toEqual({
      problem: null,
      inactive: true,
      underTest: false,
    });
    expect(app.policy).toBeNull();
  });
});
