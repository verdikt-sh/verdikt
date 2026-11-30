import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  forbiddenWrite,
  isLocalUrl,
  opensForWriting,
  takeViolations,
  writableFolders,
} from "./guards.mts";

const ROOTS = { home: "/me", allowed: ["/me/git/repo"] };
const canary = join(userInfo().homedir, ".verdikt-test-canary");

test("a write under the real home is forbidden, outside it or in the repo is not", () => {
  assert.equal(forbiddenWrite("/me/.claude/settings.json", ROOTS), true);
  assert.equal(forbiddenWrite("/me/git/repo-other/a", ROOTS), true);
  assert.equal(forbiddenWrite("/me/git/repo/a", ROOTS), false);
  assert.equal(forbiddenWrite("/tmp/a", ROOTS), false);
  assert.equal(forbiddenWrite("/meow/a", ROOTS), false);
  assert.equal(forbiddenWrite(3, ROOTS), false);
});

test("the folder VERDIKT_PERF_FIGURES names is writable, even under the real home", () => {
  const figures = "/me/work/_temp/perf-figures";
  const roots = {
    home: "/me",
    allowed: writableFolders("/me/git/repo", { VERDIKT_PERF_FIGURES: figures }),
  };

  assert.deepEqual(roots.allowed, ["/me/git/repo", figures]);
  assert.equal(forbiddenWrite(`${figures}/123.jsonl`, roots), false);
  assert.equal(forbiddenWrite("/me/work/_temp/other", roots), true);
  assert.deepEqual(writableFolders("/me/git/repo", {}), ["/me/git/repo"]);
  assert.deepEqual(
    writableFolders("/me/git/repo", { VERDIKT_PERF_FIGURES: "" }),
    ["/me/git/repo"],
  );
});

test("only the flags that write count", () => {
  assert.equal(opensForWriting("r"), false);
  assert.equal(opensForWriting(undefined), false);
  assert.equal(opensForWriting("r+"), true);
  assert.equal(opensForWriting("a"), true);
});

test("the canary: writing to the real home fails, sync and async", async () => {
  assert.throws(() => writeFileSync(canary, "x"), /real home/);
  await assert.rejects(async () => writeFile(canary, "x"), /real home/);
  await assert.rejects(async () => mkdir(canary), /real home/);
  assert.equal(existsSync(canary), false);
  assert.equal(takeViolations().length, 3);
});

test("a write elsewhere still works", () => {
  const directory = mkdtempSync(join(tmpdir(), "verdikt-guard-"));
  writeFileSync(join(directory, "file"), "x");
  rmSync(directory, { recursive: true });
  assert.deepEqual(takeViolations(), []);
});

test("fetch only reaches localhost", async () => {
  assert.equal(isLocalUrl("http://127.0.0.1:3000/x"), true);
  assert.equal(isLocalUrl("http://localhost/x"), true);
  assert.equal(isLocalUrl("http://[::1]/x"), true);
  assert.equal(isLocalUrl("/relative"), true);
  assert.equal(isLocalUrl("https://example.com"), false);
  assert.equal(isLocalUrl(new Request("https://example.com")), false);
  await assert.rejects(fetch("https://example.com"), /network/);
});

test("the claude command fails", () => {
  assert.equal(spawnSync("claude", ["--version"]).status, 1);
});
