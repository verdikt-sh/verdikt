import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const SETUP = fileURLToPath(new URL("setup.mts", import.meta.url));
const READY = `process.send("ready");`;
const STAYS = `setInterval(() => {}, 1000);`;

function temporaryFolder(t: TestContext): string {
  const folder = mkdtempSync(join(tmpdir(), "setup-spec-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

function homesIn(folder: string): string[] {
  return readdirSync(folder).filter((name) =>
    name.startsWith("verdikt-test-home-"),
  );
}

function testProcess(folder: string, script: string) {
  return spawn(
    process.execPath,
    ["--import", SETUP, "--input-type=module", "--eval", script],
    {
      env: { ...process.env, TMPDIR: folder },
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    },
  );
}

test("a test process that ends removes its home", async (t) => {
  const folder = temporaryFolder(t);
  const child = testProcess(folder, `${READY} process.disconnect();`);
  await once(child, "message");
  await once(child, "exit");
  assert.deepEqual(homesIn(folder), []);
});

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  test(`a test process stopped by ${signal} removes its home and ends by that signal`, async (t) => {
    const folder = temporaryFolder(t);
    const child = testProcess(folder, `${READY} ${STAYS}`);
    await once(child, "message");
    assert.equal(homesIn(folder).length, 1);
    child.kill(signal);
    const [, endedBy] = await once(child, "exit");
    assert.equal(endedBy, signal);
    assert.deepEqual(homesIn(folder), []);
  });
}

test("a test process that handles SIGTERM itself still decides how it ends", async (t) => {
  const folder = temporaryFolder(t);
  const child = testProcess(
    folder,
    `process.on("SIGTERM", () => process.exit(3)); ${READY} ${STAYS}`,
  );
  await once(child, "message");
  child.kill("SIGTERM");
  const [code] = await once(child, "exit");
  assert.equal(code, 3);
  assert.deepEqual(homesIn(folder), []);
});
