import { spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";

import {
  bootCheckpoints,
  GIT_ENV,
} from "@repo/core/test-utils/checkpoint-testing";
import { deviceKindOf } from "@repo/core/test-utils/device-storage-testing";
import { expect, it } from "vitest";

import { recordPerfFigure } from "../../../../../../../scripts/test-env/perf-figures.mts";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000018";

const PACKAGES = 400;

const FILES_IN_EACH = 100;

const FILES = PACKAGES * FILES_IN_EACH;

const NS_PER_MS = 1_000_000;

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, env: GIT_ENV });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  }
  return String(result.stdout).trimEnd();
}

it(`measures a worktree of ${String(FILES)} ignored files, the longest the host waited recorded`, async () => {
  const open = await bootCheckpoints(TASK_ID, git);
  for (let at = 0; at < PACKAGES; at += 1) {
    const folder = join(open.root, "node_modules", `package-${String(at)}`);
    await mkdir(folder, { recursive: true });
    await Promise.all(
      Array.from({ length: FILES_IN_EACH }, (_, file) =>
        writeFile(join(folder, `${String(file)}.js`), "content\n"),
      ),
    );
  }

  const delay = monitorEventLoopDelay({ resolution: 1 });
  const start = performance.now();
  delay.enable();
  const measured = await deviceKindOf(
    open.bed.module,
    "ignored-files",
  ).measure();
  delay.disable();
  const walked = performance.now() - start;
  await open.close();

  recordPerfFigure({
    name: `Storage: longest event loop wait while measuring ${String(FILES)} files`,
    value: delay.max / NS_PER_MS,
  });
  recordPerfFigure({
    name: `Storage: time to measure a worktree of ${String(FILES)} files`,
    value: walked,
  });
  expect(measured.bytes).toBeGreaterThan(FILES);
}, 240_000);
