import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";

import { readProcessTable } from "./process-table.mts";

const REAPER = join(import.meta.dirname, "reaper.mts");

describe("the reaper", () => {
  test("stops the children of a runner that dies without a word", async () => {
    const scratch = realpathSync(mkdtempSync(join(tmpdir(), "reaper-spec-")));
    const child = spawn(
      process.execPath,
      ["-e", "setInterval(() => null, 1000);"],
      { detached: true, stdio: "ignore" },
    );
    const died = new Promise((done) => {
      child.on("exit", (_, signal) => {
        done(signal);
      });
    });
    const entries = (await readProcessTable()).filter(
      ({ pid }) => pid === child.pid,
    );
    const reaper = spawn(process.execPath, [REAPER, scratch], {
      stdio: ["pipe", "ignore", "inherit"],
    });
    const left = new Promise((done) => {
      reaper.on("exit", done);
    });
    reaper.stdin.end(`${JSON.stringify({ entries, isReleased: false })}\n`);

    assert.equal(entries.length, 1);
    assert.equal(await died, "SIGKILL");
    await left;
    assert.equal(existsSync(scratch), false);
  });
});
