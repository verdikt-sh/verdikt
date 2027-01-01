import { spawnSync } from "node:child_process";
import { rm } from "node:fs/promises";
import { join } from "node:path";

import {
  bootCheckpoints,
  type CheckpointBed,
  GIT_ENV,
} from "@repo/core/test-utils/checkpoint-testing";
import {
  deviceKindOf,
  removeFrom,
  turnOffTask,
} from "@repo/core/test-utils/device-storage-testing";
import { createTaskInRepo } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000018";

const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-0000000000180";

const RUN_REFS = [
  `refs/verdikt/runs/${TASK_ID}/lanes/lane-1/head`,
  `refs/verdikt/runs/${TASK_ID}/lanes/lane-1/last`,
  `refs/verdikt/runs/${TASK_ID}/r1/2/careful`,
];

const REPLACED_REF = `refs/verdikt/replaced/${TASK_ID}/abc`;

const NO_TASK_REF = "refs/verdikt/unknown/thing";

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, env: GIT_ENV });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  }
  return String(result.stdout).trimEnd();
}

describe("CodeStorageService, on this device's git", () => {
  let open: CheckpointBed;

  function refs(): string[] {
    return git(open.repo, "for-each-ref", "--format=%(refname)")
      .split("\n")
      .filter((ref) => ref !== "");
  }

  function keep(ref: string): void {
    const tree = git(open.root, "rev-parse", "HEAD^{tree}");
    const commit = git(open.root, "commit-tree", tree, "-m", ref);
    git(open.root, "update-ref", ref, commit);
  }

  async function runTwice(taskId: string): Promise<void> {
    await open.write({ "one.ts": "one\n" });
    await open.checkpoints.takeBefore({ taskId, runKey: "r1", seq: 0 });
    await open.write({ "two.ts": "two\n" });
    await open.checkpoints.takeBefore({ taskId, runKey: "r2", seq: 0 });
  }

  beforeEach(async () => {
    open = await bootCheckpoints(TASK_ID, git);
    await createTaskInRepo(open.bed, {
      taskId: TASK_ID,
      root: open.repo,
      originUrl: "https://example.invalid/platform.git",
    });
    await turnOffTask(open.bed.module, TASK_ID);
    await runTwice(TASK_ID);
    keep(`refs/verdikt/archived/${TASK_ID}`);
    keep(`refs/verdikt/archived/${OTHER_TASK}`);
    keep(`refs/verdikt/checkpoints/${OTHER_TASK}/r1/0`);
    keep(NO_TASK_REF);
    for (const ref of RUN_REFS) {
      keep(ref);
    }
    keep(REPLACED_REF);
  });

  afterEach(async () => {
    await open.close();
  });

  it("lists the code of runs and the uncommitted files by task, with what they take in git", async () => {
    const { module } = open.bed;

    const code = await deviceKindOf(module, "run-code").list();
    const own = code.find(({ id }) => id === TASK_ID);
    expect(own).toMatchObject({ name: "Code of 2 runs", taskId: TASK_ID });
    expect(own?.bytes).toBeGreaterThan(0);
    const uncommitted = await deviceKindOf(module, "uncommitted-files").list();
    expect(uncommitted.map(({ id }) => id).toSorted()).toEqual([
      TASK_ID,
      OTHER_TASK,
    ]);
  });

  it("removes the code of the runs of one task and no other ref, the lanes and variants its restore needs included", async () => {
    const before = refs();
    const own = before.filter((ref) =>
      ref.startsWith(`refs/verdikt/checkpoints/${TASK_ID}/`),
    );
    expect(own.length).toBeGreaterThanOrEqual(2);

    await removeFrom(open.bed.module, { kind: "run-code", ids: [TASK_ID] });

    expect(refs()).toEqual(before.filter((ref) => !own.includes(ref)));
    await expect(
      open.checkpoints.ofRun({ taskId: TASK_ID, runKey: "r1" }),
    ).resolves.toEqual([]);
  });

  it("removes the uncommitted files of one task, those a conflict set aside included, and no other ref", async () => {
    const before = refs();

    await removeFrom(open.bed.module, {
      kind: "uncommitted-files",
      ids: [TASK_ID],
    });

    expect(refs()).toEqual(
      before.filter(
        (ref) =>
          ref !== `refs/verdikt/archived/${TASK_ID}` && ref !== REPLACED_REF,
      ),
    );
  });

  it("keeps the code of the next step after a removal", async () => {
    await removeFrom(open.bed.module, { kind: "run-code", ids: [TASK_ID] });

    await open.checkpoints.takeBefore({
      taskId: TASK_ID,
      runKey: "r1",
      seq: 0,
    });

    await expect(
      open.checkpoints.ofRun({ taskId: TASK_ID, runKey: "r1" }),
    ).resolves.toHaveLength(1);
  });

  it("lists the other repositories when one is gone from the disk", async () => {
    await rm(join(open.repo, ".git/HEAD"));

    await expect(
      deviceKindOf(open.bed.module, "run-code").list(),
    ).resolves.toEqual([]);
  });
});
