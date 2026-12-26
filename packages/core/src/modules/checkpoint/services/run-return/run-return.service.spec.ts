import { spawnSync } from "node:child_process";
import { rm } from "node:fs/promises";
import { join } from "node:path";

import { EventBus } from "@nestjs/cqrs";
import type { CheckpointService } from "@repo/core/modules/checkpoint/checkpoint.service";
import { DocumentsSetAsideEvent } from "@repo/core/modules/checkpoint/domain/checkpoint/documents-set-aside.event";
import { RunBeforeRestartService } from "@repo/core/modules/checkpoint/services/run-before-restart/run-before-restart.service";
import { RunBranchesService } from "@repo/core/modules/checkpoint/services/run-branches/run-branches.service";
import { SwitchTargetService } from "@repo/core/modules/checkpoint/services/switch-target/switch-target.service";
import { GitService } from "@repo/core/modules/git/git.service";
import {
  bootCheckpoints,
  type CheckpointBed,
  GIT_ENV,
} from "@repo/core/test-utils/checkpoint-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000020";
const RUN_ID = "0190a3c2-7b1e-7c00-8000-000000000201";
const SECOND_ID = "0190a3c2-7b1e-7c00-8000-000000000202";

function runGit(cwd: string, args: readonly string[]) {
  return spawnSync("git", args, { cwd, env: GIT_ENV });
}

function git(cwd: string, ...args: string[]): string {
  const result = runGit(cwd, args);
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  }
  return String(result.stdout).trimEnd();
}

describe("a run whose code comes back, on this device's git and disk", () => {
  let open: CheckpointBed;
  let checkpoints: CheckpointService;
  let root: string;
  let folder: string;
  let branch: string;
  let write: CheckpointBed["write"];
  let everything: CheckpointBed["everything"];
  let filesNow: CheckpointBed["filesNow"];

  beforeEach(async () => {
    open = await bootCheckpoints(TASK_ID, git);
    ({ checkpoints, root, folder, branch } = open);
    ({ write, everything, filesNow } = open);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await open.close();
  });

  function before(runKey: string, seq: number) {
    return checkpoints.takeBefore({ taskId: TASK_ID, runKey, seq });
  }

  function commit(message: string, ...paths: string[]): void {
    git(root, "add", ...paths);
    git(root, "commit", "--quiet", "-m", message);
  }

  async function firstRun(): Promise<void> {
    await before("r1", 0);
    await write({
      "plan.ts": "planned\n",
      [`${folder}/plan.md`]: "the plan\n",
    });
    commit("plan", "plan.ts");
    await write({ "draft.ts": "a draft\n" });
    await before("r1", 1);
    await write({
      "app.ts": "coded, not committed\n",
      [`${folder}/plan.md`]: "the plan, changed\n",
      [`${folder}/report.md`]: "the report\n",
    });
    await rm(join(root, "draft.ts"));
  }

  async function secondRun(): Promise<void> {
    await checkpoints.goBack({
      taskId: TASK_ID,
      runId: SECOND_ID,
      runKey: "r2",
      number: 2,
      earlier: ["r1"],
      at: { taskId: TASK_ID, runKey: "r1", seq: 1 },
      carried: [],
    });
    await checkpoints.settle(TASK_ID);
    await before("r2", 1);
    await write({
      "second.ts": "second\n",
      [`${folder}/report.md`]: "the second report\n",
    });
  }

  function workOn(runKey: string, runs = ["r1", "r2"]) {
    return checkpoints.workOn({ taskId: TASK_ID, runKey, runs });
  }

  async function restart(
    input: Partial<Parameters<CheckpointService["restart"]>[0]> = {},
  ): Promise<string | null> {
    const back = await checkpoints.restart({
      taskId: TASK_ID,
      runId: RUN_ID,
      runKey: "r1",
      at: { runKey: "r1", seq: 1 },
      playedAs: 2,
      runs: ["r1"],
      ...input,
    });
    await checkpoints.settle(TASK_ID);
    return back;
  }

  function codes(runs = ["r1"]) {
    return checkpoints.codesOf({ taskId: TASK_ID, runs });
  }

  describe("worked on again", () => {
    it("is as it was left, on its branch when nothing else moved it, and the run left can come back the same way", async () => {
      await firstRun();
      const left = await everything();
      await secondRun();
      const second = await everything();

      await expect(workOn("r1")).resolves.toBe(branch);

      const back = await everything();
      expect(back).toEqual({
        ...left,
        branches: back.branches,
        status: back.status,
        files: {
          ...left.files,
          [`${folder}/variants/_run@r2/plan.md`]: "the plan\n",
          [`${folder}/variants/_run@r2/report.md`]: "the second report\n",
        },
      });
      await expect(checkpoints.cutShort()).resolves.toEqual([]);

      await expect(workOn("r2")).resolves.toBe(`${branch}-run-2`);
      expect(await everything()).toEqual(second);
    });

    it("goes on a new branch when its own got other commits, and leaves that one alone", async () => {
      await firstRun();
      await secondRun();
      git(root, "branch", "--force", branch, "main");

      await expect(
        checkpoints.workOutlook({
          taskId: TASK_ID,
          runKey: "r1",
        }),
      ).resolves.toEqual({
        branch: `${branch}-back-1`,
        created: true,
        blocked: null,
      });
      await expect(workOn("r1")).resolves.toBe(`${branch}-back-1`);

      expect(git(root, "rev-parse", branch)).toBe(
        git(root, "rev-parse", "main"),
      );
      expect((await filesNow())["app.ts"]).toBe("coded, not committed\n");
    });

    it("is the one in the worktree, even when a later run is on the same branch", async () => {
      await firstRun();
      await checkpoints.staysOn({
        taskId: TASK_ID,
        runKey: "r2",
        earlier: ["r1"],
      });
      await write({ "second.ts": "second\n" });

      await expect(workOn("r1")).resolves.toBe(branch);

      expect(await filesNow()).not.toHaveProperty("second.ts");
      await expect(codes(["r1", "r2"])).resolves.toEqual([
        { runKey: "r1", branch, source: "worktree" },
        { runKey: "r2", branch, source: "checkpoint" },
      ]);
    });

    it("brings the comments of its documents back with them", async () => {
      await firstRun();
      await secondRun();
      const event = vi.spyOn(open.bed.module.get(EventBus), "publish");

      await workOn("r1");

      expect(event.mock.calls.flat()).toContainEqual(
        new DocumentsSetAsideEvent({
          taskId: TASK_ID,
          moves: [
            ...["plan.md", "report.md"].map((name) => ({
              from: `${folder}/${name}`,
              to: `${folder}/variants/_run@r2/${name}`,
            })),
            ...["plan.md", "report.md"].map((name) => ({
              from: `${folder}/variants/_run@r1/${name}`,
              to: `${folder}/${name}`,
            })),
          ],
        }),
      );
    });

    it("keeps a document set aside that was changed since", async () => {
      await firstRun();
      await secondRun();
      const aside = `${folder}/variants/_run@r1/report.md`;
      await write({ [aside]: "corrected by hand\n" });

      await workOn("r1");

      expect(await filesNow()).toMatchObject({
        [aside]: "corrected by hand\n",
        [`${folder}/report.md`]: "the report\n",
      });
    });

    it("keeps the corrected document apart when the worktree goes to the other run again", async () => {
      await firstRun();
      await secondRun();
      const aside = `${folder}/variants/_run@r1/report.md`;
      await write({ [aside]: "corrected by hand\n" });
      await workOn("r1");

      await workOn("r2");
      expect(await filesNow()).toMatchObject({
        [aside]: "the report\n",
        [`${folder}/variants/_run@r1/report-2.md`]: "corrected by hand\n",
        [`${folder}/report.md`]: "the second report\n",
      });

      await workOn("r1");
      expect((await filesNow())[`${folder}/report.md`]).toBe("the report\n");
      await workOn("r2");
      const names = Object.keys(await filesNow());
      expect(names).toContain(`${folder}/variants/_run@r1/report-2.md`);
      expect(names).not.toContain(`${folder}/variants/_run@r1/report-3.md`);
    });

    it("puts the files back and stays on the run there when its branch cannot be recorded", async () => {
      await firstRun();
      await secondRun();
      const second = await everything();
      vi.spyOn(
        open.bed.module.get(RunBranchesService),
        "record",
      ).mockRejectedValueOnce(new Error("the disk is full"));

      await expect(workOn("r1")).rejects.toThrow("put them all back");

      expect(await everything()).toEqual(second);
      await expect(
        checkpoints.runThere({ taskId: TASK_ID, runs: ["r1", "r2"] }),
      ).resolves.toBe("r2");
    });

    it("puts the files back and stays on the run there when the switch cannot be settled", async () => {
      await firstRun();
      await secondRun();
      const second = await everything();
      vi.spyOn(
        open.bed.module.get(SwitchTargetService),
        "documentsMoved",
      ).mockRejectedValueOnce(new Error("git is gone"));

      await expect(workOn("r1")).rejects.toThrow("put them all back");

      expect(await everything()).toEqual(second);
      await expect(
        checkpoints.runThere({ taskId: TASK_ID, runs: ["r1", "r2"] }),
      ).resolves.toBe("r2");
    });
  });

  describe("restarted from a step", () => {
    it("starts from the files before the step on the same branch when nothing was committed since, and stays in the list as it was", async () => {
      await firstRun();
      const left = await everything();

      await expect(
        checkpoints.restartOutlook({
          taskId: TASK_ID,
          runKey: "r1",
          at: { runKey: "r1", seq: 1 },
          runs: ["r1"],
        }),
      ).resolves.toEqual({
        branch,
        created: false,
        isThere: true,
        blocked: null,
      });
      await expect(restart()).resolves.toBe(branch);

      expect(await filesNow()).toEqual({
        ...left.files,
        "app.ts": "start\n",
        "draft.ts": "a draft\n",
        [`${folder}/plan.md`]: "the plan\n",
        [`${folder}/variants/_run@r1-1/plan.md`]: "the plan, changed\n",
        [`${folder}/variants/_run@r1-1/report.md`]: "the report\n",
        [`${folder}/report.md`]: undefined,
      });
      await expect(codes()).resolves.toEqual([
        { runKey: "r1-1", branch, source: "checkpoint" },
        { runKey: "r1", branch, source: "worktree" },
      ]);
      const [former, now] = await checkpoints.countsOf({
        taskId: TASK_ID,
        runs: ["r1"],
      });
      expect(former).toMatchObject({ runKey: "r1-1", files: 2, documents: 3 });
      expect(now).toMatchObject({ runKey: "r1", files: 2, documents: 2 });

      await write({ "again.ts": "again\n" });
      await expect(workOn("r1-1", ["r1"])).resolves.toBe(branch);
      expect((await everything()).index).toBe(left.index);
      expect(await filesNow()).toEqual({
        ...left.files,
        [`${folder}/variants/_run@r1/plan.md`]: "the plan\n",
      });
    });

    it("goes on a new branch when a commit was made since, and the run before the restart keeps its own", async () => {
      await firstRun();
      commit("code", "app.ts");
      const left = await everything();

      await expect(restart()).resolves.toBe(`${branch}-restart-1`);

      expect(git(root, "log", "--format=%s")).toBe("plan\nfirst");
      expect(git(root, "log", "--format=%s", branch)).toBe("code\nplan\nfirst");
      await expect(codes()).resolves.toEqual([
        { runKey: "r1-1", branch, source: "checkpoint" },
        { runKey: "r1", branch: `${branch}-restart-1`, source: "worktree" },
      ]);
      await before("r1", 2);
      await write({ "app.ts": "coded again\n" });
      commit("code again", "app.ts");

      await expect(
        restart({ at: { runKey: "r1", seq: 2 }, playedAs: 3 }),
      ).resolves.toBe(`${branch}-restart-2`);
      await expect(codes()).resolves.toMatchObject([
        { runKey: "r1-1", branch },
        { runKey: "r1-2", branch: `${branch}-restart-1` },
        { runKey: "r1", branch: `${branch}-restart-2` },
      ]);

      await expect(workOn("r1-1", ["r1"])).resolves.toBe(branch);
      expect(await everything()).toMatchObject({
        head: left.head,
        commit: left.commit,
        index: left.index,
      });
      expect((await filesNow())["app.ts"]).toBe("coded, not committed\n");
    });

    it("resumes on its own branch when the worktree is on another run", async () => {
      await firstRun();
      await secondRun();
      await workOn("r1");
      const first = await everything();

      await expect(
        restart({
          runId: SECOND_ID,
          runKey: "r2",
          at: { runKey: "r2", seq: 1 },
          runs: ["r1", "r2"],
        }),
      ).resolves.toBe(`${branch}-run-2`);

      const now = await everything();
      expect(now.head).toBe(`refs/heads/${branch}-run-2`);
      expect(now.files).not.toHaveProperty("second.ts");
      expect(now.files).toMatchObject({
        "draft.ts": "a draft\n",
        [`${folder}/plan.md`]: "the plan\n",
        [`${folder}/variants/_run@r2-1/report.md`]: "the second report\n",
        [`${folder}/variants/_run@r1/report.md`]: "the report\n",
      });
      await expect(codes(["r1", "r2"])).resolves.toEqual([
        { runKey: "r1", branch, source: "checkpoint" },
        { runKey: "r2-1", branch: `${branch}-run-2`, source: "checkpoint" },
        { runKey: "r2", branch: `${branch}-run-2`, source: "worktree" },
      ]);
      await expect(
        checkpoints.codeOf({
          taskId: TASK_ID,
          runs: ["r1", "r2"],
          runKey: "r2-1",
          against: "r2",
        }),
      ).resolves.toMatchObject({ files: [{ path: "second.ts" }] });

      await expect(workOn("r1")).resolves.toBe(branch);
      const back = await everything();
      expect(back).toMatchObject({
        head: first.head,
        commit: first.commit,
        index: first.index,
      });
      expect(back.files["app.ts"]).toBe("coded, not committed\n");
      expect(back.files[`${folder}/report.md`]).toBe("the report\n");
    });

    it("changes nothing when no checkpoint was taken before the step", async () => {
      await firstRun();
      const left = await everything();

      await expect(
        checkpoints.restartOutlook({
          taskId: TASK_ID,
          runKey: "r1",
          at: { runKey: "r1", seq: 7 },
          runs: ["r1"],
        }),
      ).resolves.toBeNull();
      await expect(
        restart({ at: { runKey: "r1", seq: 7 } }),
      ).resolves.toBeNull();

      expect(await everything()).toEqual(left);
      await expect(codes()).resolves.toHaveLength(1);
    });

    it("is not undone by a later refusal once it was saved", async () => {
      await firstRun();
      checkpoints.tellsSavedRunsWith(() => Promise.resolve(true));
      await checkpoints.restart({
        taskId: TASK_ID,
        runId: RUN_ID,
        runKey: "r1",
        at: { runKey: "r1", seq: 1 },
        playedAs: 2,
        runs: ["r1"],
      });
      const restarted = await everything();

      await checkpoints.undo(TASK_ID);

      expect(await everything()).toEqual(restarted);
      await expect(codes()).resolves.toHaveLength(2);
    });

    it("keeps what the run was in the list when the user moved the worktree before it was undone", async () => {
      await firstRun();
      await checkpoints.restart({
        taskId: TASK_ID,
        runId: RUN_ID,
        runKey: "r1",
        at: { runKey: "r1", seq: 1 },
        playedAs: 2,
        runs: ["r1"],
      });
      commit("made since", "draft.ts");

      await checkpoints.undo(TASK_ID);

      await expect(codes()).resolves.toMatchObject([
        { runKey: "r1-1", source: "checkpoint" },
        { runKey: "r1" },
      ]);
    });

    it("leaves no run before a restart behind when it is undone", async () => {
      await firstRun();
      const left = await everything();
      await checkpoints.restart({
        taskId: TASK_ID,
        runId: RUN_ID,
        runKey: "r1",
        at: { runKey: "r1", seq: 1 },
        playedAs: 2,
        runs: ["r1"],
      });

      await checkpoints.undo(TASK_ID);

      expect(await everything()).toEqual(left);
      await expect(codes()).resolves.toEqual([
        { runKey: "r1", branch, source: "worktree" },
      ]);
      await expect(checkpoints.wasPutBack(TASK_ID)).resolves.toBe(false);
    });

    it("puts everything back when the run before the restart cannot be recorded", async () => {
      await firstRun();
      const left = await everything();
      vi.spyOn(
        open.bed.module.get(RunBranchesService),
        "handsOver",
      ).mockRejectedValueOnce(new Error("the disk is full"));

      await expect(restart()).rejects.toThrow("the disk is full");

      expect(await everything()).toEqual(left);
      await expect(codes()).resolves.toEqual([
        { runKey: "r1", branch, source: "worktree" },
      ]);
    });

    it("changes nothing when the last checkpoint of a run away from the worktree cannot be kept", async () => {
      await firstRun();
      await secondRun();
      const second = await everything();
      vi.spyOn(
        open.bed.module.get(RunBeforeRestartService),
        "takesLast",
      ).mockResolvedValueOnce(false);

      await expect(restart({ runs: ["r1", "r2"] })).rejects.toThrow(
        "nothing changed",
      );

      expect(await everything()).toEqual(second);
      await expect(codes(["r1", "r2"])).resolves.toHaveLength(2);
    });

    it("leaves no run before a restart behind when git could not even prepare it", async () => {
      await firstRun();
      const left = await everything();
      vi.spyOn(open.bed.module.get(GitService), "commitTree").mockResolvedValue(
        null,
      );

      await expect(restart()).rejects.toThrow("nothing changed");

      expect(await everything()).toEqual(left);
      await expect(codes()).resolves.toHaveLength(1);
    });

    it.each([
      { saved: false, expected: "puts everything back" },
      { saved: true, expected: "keeps it" },
    ])(
      "$expected at the next launch when the app closed with the restart saved: $saved",
      async ({ saved }) => {
        await firstRun();
        const left = await everything();
        const asked: unknown[] = [];
        checkpoints.tellsSavedRunsWith((place) => {
          asked.push(place);
          return Promise.resolve(saved);
        });
        await checkpoints.restart({
          taskId: TASK_ID,
          runId: RUN_ID,
          runKey: "r1",
          at: { runKey: "r1", seq: 1 },
          playedAs: 2,
          runs: ["r1"],
        });

        await checkpoints.recover(TASK_ID);

        expect(asked).toEqual([{ runId: RUN_ID, seq: 2 }]);
        await expect(codes()).resolves.toHaveLength(saved ? 2 : 1);
        await expect(checkpoints.wasPutBack(TASK_ID)).resolves.toBe(!saved);
        const { files } = await everything();
        expect(files["app.ts"]).toBe(saved ? "start\n" : left.files["app.ts"]);
      },
    );
  });
});
