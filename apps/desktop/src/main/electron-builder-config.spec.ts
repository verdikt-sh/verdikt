import { createRequire } from "node:module";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const CONFIG = "../../electron-builder.config.cjs";

function loadConfig(): unknown {
  delete require.cache[require.resolve(CONFIG)];
  return require(CONFIG);
}

function inspectable(): unknown {
  const fuses: unknown = Reflect.get(Object(loadConfig()), "electronFuses");
  return Reflect.get(Object(fuses), "enableNodeCliInspectArguments");
}

function configOf(channel: string): unknown {
  vi.stubEnv("VERDIKT_CHANNEL", channel);
  return loadConfig();
}

function macOf(config: unknown): unknown {
  return Reflect.get(Object(config), "mac");
}

function stubDeveloperId(): void {
  vi.stubEnv("CSC_LINK", "base64-of-a-p12");
  vi.stubEnv("CSC_KEY_PASSWORD", "p12-password");
}

function stubApiKey(): void {
  vi.stubEnv("APPLE_API_KEY", "/tmp/AuthKey.p8");
  vi.stubEnv("APPLE_API_KEY_ID", "KEY1234567");
  vi.stubEnv("APPLE_API_ISSUER", "00000000-0000-0000-0000-000000000000");
}

function feed(channel: string): unknown {
  return [
    {
      provider: "generic",
      url: "https://github.com/verdikt-sh/verdikt/releases/latest/download",
      channel,
    },
  ];
}

function configAtVersion(version: string): unknown {
  const manifest: unknown = require("../../package.json");
  const real: unknown = Reflect.get(Object(manifest), "version");
  Reflect.set(Object(manifest), "version", version);
  try {
    return loadConfig();
  } finally {
    Reflect.set(Object(manifest), "version", real);
  }
}

const SIGNING_ENV = [
  "CSC_LINK",
  "CSC_KEY_PASSWORD",
  "APPLE_API_KEY",
  "APPLE_API_KEY_ID",
  "APPLE_API_ISSUER",
  "APPLE_ID",
  "APPLE_APP_SPECIFIC_PASSWORD",
  "APPLE_TEAM_ID",
];

describe("the packaged app's build config", () => {
  beforeEach(() => {
    for (const name of SIGNING_ENV) {
      vi.stubEnv(name, "");
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("versions a beta's deb below the release it leads to, as dpkg orders versions", () => {
    expect(configAtVersion("0.7.0-beta.2")).toMatchObject({
      deb: { fpm: ["--version", "0.7.0~beta.2"] },
    });
    expect(configAtVersion("0.7.0")).toMatchObject({
      deb: { fpm: ["--version", "0.7.0"] },
    });
  });

  it("builds stable unless a channel is asked for", () => {
    expect(loadConfig()).toMatchObject({
      appId: "sh.verdikt.desktop",
      productName: "Verdikt",
      extraMetadata: { productName: "Verdikt" },
      protocols: [{ schemes: ["verdikt"] }],
      directories: { output: "release" },
    });
  });

  it("gives a test build its own identity, so it cannot pass for stable", () => {
    vi.stubEnv("VERDIKT_TEST_BUILD", "1");

    expect(loadConfig()).toMatchObject({
      appId: "sh.verdikt.desktop.test",
      productName: "Verdikt Test",
      extraMetadata: { productName: "Verdikt Test" },
      protocols: [{ schemes: ["verdikt-test"] }],
      directories: { output: "release/test" },
    });
  });

  it("refuses the test channel for a distributable build", () => {
    vi.stubEnv("VERDIKT_CHANNEL", "test");

    expect(loadConfig).toThrow("the test channel needs VERDIKT_TEST_BUILD=1");
  });

  it("keeps a channel asked for on a test build", () => {
    vi.stubEnv("VERDIKT_TEST_BUILD", "1");
    vi.stubEnv("VERDIKT_CHANNEL", "beta");

    expect(loadConfig()).toMatchObject({
      productName: "Verdikt Beta",
      directories: { output: "release/beta" },
    });
  });

  it("gives beta its own identity, so it installs beside stable", () => {
    vi.stubEnv("VERDIKT_CHANNEL", "beta");

    expect(loadConfig()).toMatchObject({
      appId: "sh.verdikt.desktop.beta",
      productName: "Verdikt Beta",
      extraMetadata: { productName: "Verdikt Beta" },
      protocols: [{ schemes: ["verdikt-beta"] }],
      directories: { output: "release/beta" },
    });
  });

  it("names the downloads after the product, with no space a release would rename", () => {
    expect(configOf("stable")).toMatchObject({
      mac: { artifactName: "Verdikt-${version}-${arch}.${ext}" },
      linux: { artifactName: "Verdikt-${version}-${arch}.${ext}" },
    });
    expect(configOf("beta")).toMatchObject({
      mac: { artifactName: "Verdikt-Beta-${version}-${arch}.${ext}" },
      linux: { artifactName: "Verdikt-Beta-${version}-${arch}.${ext}" },
    });
  });

  it("refuses a channel that does not exist", () => {
    vi.stubEnv("VERDIKT_CHANNEL", "nightly");

    expect(loadConfig).toThrow('unknown VERDIKT_CHANNEL "nightly"');
  });

  it("keeps run-as-node on, because the process watchdog and the agent command run with it", () => {
    const fuses: unknown = Reflect.get(Object(loadConfig()), "electronFuses");

    expect(Reflect.get(Object(fuses), "runAsNode")).toBe(true);
  });

  it("leaves the test agents out unless a test build asks for them", () => {
    const excluded = "!dist/host/test-agents.mjs";

    expect(Reflect.get(Object(loadConfig()), "files")).toContain(excluded);

    vi.stubEnv("VERDIKT_TEST_BUILD", "1");

    expect(Reflect.get(Object(loadConfig()), "files")).not.toContain(excluded);
  });

  it("puts the third-party notices beside the app, not inside the asar", () => {
    const config = loadConfig();
    expect(config).toMatchObject({
      extraResources: [
        { from: "dist/THIRD_PARTY_NOTICES.txt", to: "THIRD_PARTY_NOTICES.txt" },
      ],
    });
    expect(Reflect.get(Object(config), "files")).toContain(
      "!dist/THIRD_PARTY_NOTICES.txt",
    );
  });

  it("unpacks the staged native modules, so pty.node and spawn-helper run from disk", () => {
    expect(Reflect.get(Object(loadConfig()), "asarUnpack")).toEqual([
      "dist/host/node_modules/**",
    ]);
  });

  it("signs ad hoc when no Developer ID is given, so an Apple Silicon Mac opens it all the same", () => {
    for (const testBuild of ["", "1"]) {
      vi.stubEnv("VERDIKT_TEST_BUILD", testBuild);
      const config = loadConfig();

      expect(macOf(config)).toMatchObject({ identity: "-", notarize: false });
      expect(Reflect.has(Object(config), "afterSign")).toBe(false);
    }
  });

  it("signs with the Developer ID CSC_LINK gives, and notarizes with an App Store Connect key", () => {
    stubDeveloperId();
    stubApiKey();

    const mac = macOf(loadConfig());

    expect(Reflect.has(Object(mac), "identity")).toBe(false);
    expect(mac).toMatchObject({ notarize: true });
  });

  it("notarizes with an Apple ID and its team too", () => {
    stubDeveloperId();
    vi.stubEnv("APPLE_ID", "release@example.com");
    vi.stubEnv("APPLE_APP_SPECIFIC_PASSWORD", "app-password");
    vi.stubEnv("APPLE_TEAM_ID", "TEAM123456");

    expect(macOf(loadConfig())).toMatchObject({ notarize: true });
  });

  it("does not notarize a build signed without a whole set of notarization credentials", () => {
    stubDeveloperId();
    vi.stubEnv("APPLE_API_KEY", "/tmp/AuthKey.p8");

    expect(macOf(loadConfig())).toMatchObject({ notarize: false });
  });

  it("never notarizes a build signed ad hoc, whatever credentials are set", () => {
    stubApiKey();

    expect(macOf(loadConfig())).toMatchObject({
      identity: "-",
      notarize: false,
    });
  });

  it("keeps a test build ad hoc even when a Developer ID is given", () => {
    vi.stubEnv("VERDIKT_TEST_BUILD", "1");
    stubDeveloperId();
    stubApiKey();

    const config = loadConfig();

    expect(macOf(config)).toMatchObject({ identity: "-", notarize: false });
    expect(Reflect.get(Object(macOf(config)), "publish")).toBeNull();
  });

  it("gives a build signed with the Developer ID the update feed of its channel, on macOS only", () => {
    stubDeveloperId();

    const stable = configOf("stable");
    expect(Reflect.get(Object(macOf(stable)), "publish")).toEqual(
      feed("latest"),
    );
    expect(Reflect.get(Object(stable), "publish")).toBeNull();
    expect(Reflect.get(Object(macOf(configOf("beta"))), "publish")).toEqual(
      feed("beta"),
    );
  });

  it("gives a build signed ad hoc no update feed, so it never turns its updater on", () => {
    const config = loadConfig();

    expect(Reflect.get(Object(macOf(config)), "publish")).toBeNull();
    expect(Reflect.get(Object(config), "publish")).toBeNull();
  });

  it("builds the arch the native modules were staged for, and names it in each download", () => {
    vi.stubEnv("VERDIKT_TARGET_ARCH", "x64");

    expect(Reflect.get(Object(loadConfig()), "mac")).toMatchObject({
      artifactName: "Verdikt-${version}-${arch}.${ext}",
      target: [
        { target: "dmg", arch: ["x64"] },
        { target: "zip", arch: ["x64"] },
      ],
    });
  });

  it("builds the machine's own arch unless one is asked for", () => {
    expect(Reflect.get(Object(loadConfig()), "mac")).toMatchObject({
      target: [
        { target: "dmg", arch: [process.arch] },
        { target: "zip", arch: [process.arch] },
      ],
    });
  });

  it("keeps the inspect flags off unless a test build asks for them", () => {
    expect(inspectable()).toBe(false);

    vi.stubEnv("VERDIKT_TEST_BUILD", "1");

    expect(inspectable()).toBe(true);
  });
});
