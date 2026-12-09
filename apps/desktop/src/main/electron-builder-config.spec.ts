import { createRequire } from "node:module";

import { afterEach, describe, expect, it, vi } from "vitest";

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

describe("the packaged app's build config", () => {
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

  it("signs ad hoc, so an Apple Silicon Mac opens a build no Developer ID signed", () => {
    for (const testBuild of ["", "1"]) {
      vi.stubEnv("VERDIKT_TEST_BUILD", testBuild);
      const config = loadConfig();
      const mac: unknown = Reflect.get(Object(config), "mac");

      expect(Reflect.get(Object(mac), "identity")).toBe("-");
      expect(Reflect.has(Object(config), "afterSign")).toBe(false);
    }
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
