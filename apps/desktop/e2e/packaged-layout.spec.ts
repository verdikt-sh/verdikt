import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { fakeClaudeEnv, installFakeClaude } from "./fake-claude.js";
import { PACKAGED_TAG, packagedResources, withApp } from "./launch-app.js";
import { lastPid } from "./log-files.js";
import { heading } from "./new-task-screen.js";
import {
  closeTerminal,
  installTerminalProbe,
  openProbedTerminal,
  readTerminal,
  typeInto,
} from "./terminal-probe.js";

const executable = process.env.VERDIKT_E2E_EXECUTABLE;
const LSOF = "/usr/sbin/lsof";
const CODESIGN = "/usr/bin/codesign";
const EXECUTABLE_MODE = 0o755;
const PREBUILD = `${process.platform}-${process.arch}`;

function unpacked(...path: string[]): string {
  return join(packagedResources(), "app.asar.unpacked", ...path);
}

function signature(bundle: string): string {
  const result = spawnSync(CODESIGN, ["-dvv", bundle], { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`codesign -dvv failed: ${result.stderr}`);
  }
  return result.stderr;
}

function openFiles(pid: number): string[] {
  return execFileSync(LSOF, ["-n", "-P", "-p", String(pid), "-Fn"], {
    encoding: "utf8",
  })
    .split("\n")
    .filter((line) => line.startsWith("n"))
    .map((line) => line.slice(1));
}

test.describe("the packaged app's layout", { tag: PACKAGED_TAG }, () => {
  test.skip(executable === undefined, "only a packaged app has this layout");

  test("unpacks only the native modules, with spawn-helper executable", () => {
    const helper = unpacked(
      "dist",
      "host",
      "node_modules",
      "node-pty",
      "prebuilds",
      PREBUILD,
      "spawn-helper",
    );

    expect(statSync(helper).mode % 0o1000).toBe(EXECUTABLE_MODE);
    expect(readdirSync(unpacked("dist"))).toEqual(["host"]);
    expect(readdirSync(unpacked("dist", "host"))).toEqual(["node_modules"]);
    expect(
      existsSync(join(packagedResources(), "app.asar.unpacked.unpacked")),
    ).toBe(false);
  });

  test("runs a script in Node mode, as the agent command does, with fetch", () => {
    const folder = mkdtempSync(join(tmpdir(), "verdikt-node-mode-"));
    const script = join(folder, "versions.cjs");
    writeFileSync(
      script,
      'process.stdout.write(process.versions.node + " " + typeof fetch);\n',
    );
    try {
      const printed = execFileSync(executable ?? "", [script], {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        encoding: "utf8",
      });

      expect(printed).toMatch(/^\d+\.\d+\.\d+ function$/u);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test("is signed ad hoc by the fuses only, with no identity", () => {
    const details = signature(join(packagedResources(), "..", ".."));

    expect(details).toContain("Signature=adhoc");
    expect(details).toContain("TeamIdentifier=not set");
    expect(details).not.toContain("Authority=");
  });

  test("loads pty.node from app.asar.unpacked in the pty process", async () => {
    const directory = test.info().outputPath("fake-claude");
    const env = fakeClaudeEnv(
      installFakeClaude(directory, join(directory, "agents.ndjson")),
      "echo",
    );
    const userData = test.info().outputPath("user-data");
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await expect(heading(page)).toBeVisible();
        await installTerminalProbe(page, test.info().outputPath("probe"));
        const terminalId = await openProbedTerminal(page);
        await typeInto(page, terminalId, "packaged\r");
        await expect
          .poll(async () => (await readTerminal(page, terminalId)).output)
          .toContain("echo:packaged");

        const ptyNative = openFiles(
          lastPid(userData, "pty process ready"),
        ).filter((path) => path.endsWith("/pty.node"));

        expect(ptyNative).toEqual([
          realpathSync(
            unpacked(
              "dist",
              "host",
              "node_modules",
              "node-pty",
              "prebuilds",
              PREBUILD,
              "pty.node",
            ),
          ),
        ]);
        await closeTerminal(page, terminalId);
      },
      { env: env },
    );
  });
});
