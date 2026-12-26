import { CommandBus } from "@nestjs/cqrs";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import { FlowRunStoppedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-stopped.event";
import { FlowVariantEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variant-ended.event";
import { FlowVariantsStartingEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variants-starting.event";
import {
  FlowService,
  type VariantPlace,
} from "@repo/core/modules/flow/flow.service";
import { GitService } from "@repo/core/modules/git/git.service";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { writeCommentThread } from "@repo/core/test-utils/comment-testing";
import {
  createFlowTask,
  FLOW_BED_ROOT,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import {
  bootVariants,
  CAREFUL,
  TERSE,
  VARIANT_RUN_ID as RUN_ID,
  VARIANT_TASK_ID as TASK_ID,
  variantDirOf,
  type VariantBed,
  variantPlaceOf,
  variantStepRules as variantStep,
} from "@repo/core/test-utils/variant-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const REFS = `refs/verdikt/runs/${TASK_ID}/r1/try`;

describe("VariantWorkspaceService", () => {
  let variants: VariantBed;
  let bed: VariantBed["bed"];
  let disk: VariantBed["disk"];
  let worktree: string;
  let documents: string;
  let ready: VariantBed["ready"];
  let setAside: VariantBed["setAside"];
  let kept: VariantBed["kept"];

  beforeEach(async () => {
    variants = await bootVariants();
    ({ bed, disk, worktree, documents, ready, setAside, kept } = variants);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function start(...args: Parameters<VariantBed["start"]>): Promise<void> {
    return variants.start(...args);
  }

  function play(...args: Parameters<VariantBed["play"]>): Promise<void> {
    return variants.play(...args);
  }

  function keep(...args: Parameters<VariantBed["keep"]>): Promise<void> {
    return variants.keep(...args);
  }

  function write(place: VariantPlace, text: string): void {
    disk.put(`${worktree}/${variantDirOf(place)}/summary.md`, text);
  }

  async function commented(): Promise<string[]> {
    const threads = await bed.module.get(CommentService).threadsOf(TASK_ID);
    return threads.map(({ path }) => path);
  }

  function relative(path: string): string {
    return path.slice(worktree.length + 1);
  }

  it("snapshots the start under a ref, and copies the task's documents and state paths beside it", async () => {
    await start();

    const commit = bed.git.refsOf(worktree).includes(`${REFS}/start`);
    expect(commit).toBe(true);
    expect(ready).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 1,
      outcome: { kind: "start", commit: expect.any(String) },
    });
    const folder = `${worktree}/.verdikt/runs/r1/try/start`;
    expect(disk.read(`${folder}/documents/plan.md`)).toBe("the plan\n");
    expect(disk.read(`${folder}/state/state.json`)).toBe("{}\n");
    expect(disk.read(`${worktree}/.verdikt/runs/.gitignore`)).toBe("*\n");
  });

  it("makes the artifacts folder of every variant before they start, and starts them still when one cannot be made", async () => {
    const createFolder = vi
      .spyOn(disk, "createFolder")
      .mockResolvedValueOnce(false);

    await start();

    expect(createFolder.mock.calls.map(([path]) => path)).toEqual([
      `${worktree}/${variantDirOf(CAREFUL)}`,
      `${worktree}/${variantDirOf(TERSE)}`,
    ]);
    expect(ready).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 1,
      outcome: { kind: "start", commit: expect.any(String) },
    });
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        level: "warn",
        message: "the artifacts folder of a variant could not be made",
      }),
    );
  });

  it("sets a variant aside under its ref and folder, then puts the worktree, documents and state back to the start", async () => {
    await start();

    await play(CAREFUL, {
      file: "careful.ts",
      text: "c\n",
      plan: "careful plan\n",
    });

    expect(setAside).toHaveBeenLastCalledWith({
      runId: RUN_ID,
      seq: 2,
      outcome: { kind: "set-aside" },
    });
    expect(bed.git.refsOf(worktree)).toEqual([
      `${REFS}/careful`,
      `${REFS}/start`,
    ]);
    expect([...bed.git.filesOf(worktree).keys()]).toEqual(["app.ts"]);
    expect(disk.read(`${documents}/plan.md`)).toBe("the plan\n");
    expect(disk.read(`${worktree}/state.json`)).toBe("{}\n");
    const folder = `${worktree}/.verdikt/runs/r1/try/careful`;
    expect(disk.read(`${folder}/files/careful.ts`)).toBe("c\n");
    expect(disk.read(`${folder}/documents/plan.md`)).toBe("careful plan\n");
    expect(disk.read(`${folder}/state/state.json`)).toBe('{"by":"careful"}\n');
  });

  it("sets the same variant aside twice without losing what it changed", async () => {
    await start();
    await play(CAREFUL, {
      file: "careful.ts",
      text: "c\n",
      plan: "careful plan\n",
    });

    bed.events.publish(
      new FlowVariantEndedEvent({
        runId: RUN_ID,
        taskId: TASK_ID,
        seq: 2,
        variantStep: variantStep(),
        start: variants.startCommit(),
        place: CAREFUL,
        playedAt: 1,
      }),
    );
    await vi.waitFor(() => {
      expect(setAside).toHaveBeenCalledTimes(2);
    });
    await keep(CAREFUL);

    expect(bed.git.filesOf(worktree).get("careful.ts")).toBe("c\n");
  });

  it("finishes a reset the app stopped in the middle of, without rewriting the variant it had kept", async () => {
    await start();
    await play(CAREFUL, {
      file: "careful.ts",
      text: "c\n",
      plan: "careful plan\n",
    });
    const git = bed.module.get(GitService);
    const ref = `${REFS}/careful`;
    const keptCommit = await git.commitOf({ root: worktree, revision: ref });
    await git.setRef({
      root: worktree,
      ref: `${REFS}/start.reset.careful/1`,
      commit: keptCommit ?? "",
    });
    bed.git.filesOf(worktree).set("half.ts", "half reset\n");

    await play(CAREFUL, {
      file: "app.ts",
      text: "half reset\n",
      plan: "half reset\n",
    });

    await expect(git.commitOf({ root: worktree, revision: ref })).resolves.toBe(
      keptCommit,
    );
    expect([...bed.git.filesOf(worktree)]).toEqual([["app.ts", "start\n"]]);
    expect(disk.read(`${documents}/plan.md`)).toBe("the plan\n");
    expect(
      disk.read(`${worktree}/.verdikt/runs/r1/try/careful/documents/plan.md`),
    ).toBe("careful plan\n");
    const [left = "", ...others] = bed.git
      .refsOf(worktree)
      .filter((one) => one.startsWith(`${REFS}/start.left.careful/`));
    expect(others).toEqual([]);
    expect(bed.git.refsOf(worktree)).toEqual([ref, `${REFS}/start`, left]);
    const blob = await git.treeFile({
      root: worktree,
      commit: (await git.commitOf({ root: worktree, revision: left })) ?? "",
      path: "half.ts",
      maxBytes: 1024,
    });
    expect(new TextDecoder().decode(blob?.bytes ?? new Uint8Array())).toBe(
      "half reset\n",
    );
  });

  it("marks the worktree as being reset while it resets it, and keeps the mark when the reset fails, so nothing kept is written again", async () => {
    await start();
    const git = bed.module.get(GitService);
    vi.spyOn(git, "resetHead").mockResolvedValueOnce(false);

    await play(CAREFUL, { file: "c.ts", text: "c\n", plan: "p\n" });

    expect(setAside).toHaveBeenLastCalledWith(
      expect.objectContaining({
        outcome: expect.objectContaining({ kind: "failed" }),
      }),
    );
    expect(bed.git.refsOf(worktree)).toContain(`${REFS}/start.reset.careful/1`);
    const ref = `${REFS}/careful`;
    const keptCommit = await git.commitOf({ root: worktree, revision: ref });

    await play(CAREFUL, { file: "half.ts", text: "half\n", plan: "half\n" });

    await expect(git.commitOf({ root: worktree, revision: ref })).resolves.toBe(
      keptCommit,
    );
    expect(bed.git.refsOf(worktree)).not.toContain(
      `${REFS}/start.reset.careful/1`,
    );
  });

  it("sets aside what a variant wrote when it ran again, whatever mark an earlier play left", async () => {
    await start();
    const git = bed.module.get(GitService);
    vi.spyOn(git, "resetHead").mockResolvedValueOnce(false);
    await play(CAREFUL, { file: "c.ts", text: "first\n", plan: "p\n" });
    const firstCommit = await git.commitOf({
      root: worktree,
      revision: `${REFS}/careful`,
    });

    await play(CAREFUL, {
      file: "c.ts",
      text: "again\n",
      plan: "p\n",
      playedAt: 2,
    });

    await expect(
      git.commitOf({ root: worktree, revision: `${REFS}/careful` }),
    ).resolves.not.toBe(firstCommit);
    expect(
      disk.read(`${worktree}/.verdikt/runs/r1/try/careful/files/c.ts`),
    ).toBe("again\n");
    expect(bed.git.refsOf(worktree)).toEqual([
      `${REFS}/careful`,
      `${REFS}/start`,
    ]);
  });

  it("says in the log, with the run, that the mark of a reset stays when git cannot delete it", async () => {
    await start();
    vi.spyOn(bed.module.get(GitService), "deleteRefs").mockResolvedValue(false);

    await play(CAREFUL, { file: "c.ts", text: "c\n", plan: "p\n" });

    expect(setAside).toHaveBeenLastCalledWith(
      expect.objectContaining({ outcome: { kind: "set-aside" } }),
    );
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        message: "the reset marker of a variant stayed",
        fields: expect.objectContaining({ runId: RUN_ID }),
      }),
    );
  });

  it("fails the start of the variants when the worktree cannot be waited for, and logs the run", async () => {
    vi.spyOn(bed.module.get(WorktreeService), "settled").mockRejectedValueOnce(
      new Error("gone"),
    );

    await start();

    expect(ready).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 1,
      outcome: {
        kind: "failed",
        reason: "The variant workspace could not be prepared.",
      },
    });
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        message: "a variant workspace step failed",
        fields: expect.objectContaining({ runId: RUN_ID, seq: 1 }),
      }),
    );
  });

  it("keeps the winner: merges its changes, brings back its documents and state, and leaves the loser's work readable", async () => {
    await start();
    await play(CAREFUL, {
      file: "careful.ts",
      text: "c\n",
      plan: "careful plan\n",
    });
    await play(TERSE, { file: "terse.ts", text: "t\n", plan: "terse plan\n" });
    disk.put(`${worktree}/.verdikt/runs/r1/try/terse/notes.txt`, "artifact\n");

    await keep(CAREFUL);

    expect(kept).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 4,
      outcome: { kind: "kept" },
    });
    expect([...bed.git.filesOf(worktree).keys()].toSorted()).toEqual([
      "app.ts",
      "careful.ts",
    ]);
    expect(disk.read(`${documents}/plan.md`)).toBe("careful plan\n");
    expect(disk.read(`${worktree}/state.json`)).toBe('{"by":"careful"}\n');
    expect(disk.read(`${documents}/variants/terse/plan.md`)).toBe(
      "terse plan\n",
    );
    expect(disk.read(`${documents}/variants/terse/notes.txt`)).toBe(
      "artifact\n",
    );
    expect(
      disk.read(`${worktree}/.verdikt/runs/r1/try/terse/files/terse.ts`),
    ).toBe("t\n");
    expect(bed.git.refsOf(worktree)).toEqual([
      `${REFS}/careful`,
      `${REFS}/start`,
      `${REFS}/terse`,
    ]);
  });

  async function playBoth(): Promise<void> {
    await play(CAREFUL, {
      file: "careful.ts",
      text: "c\n",
      plan: "careful plan\n",
    });
    await play(TERSE, {
      file: "terse.ts",
      text: "t\n",
      plan: "terse plan\n",
    });
  }

  describe("the documents of the task when a variant is kept", () => {
    const LONG = `${"r".repeat(252)}.md`;

    it("keeps every document written after the variants ended, in a folder too, beside the winner's own", async () => {
      await start();
      await playBoth();
      disk.put(`${documents}/report.html`, "<h1>Report</h1>\n");
      disk.put(`${documents}/reports/deep/table.html`, "<table></table>\n");
      disk.put(`${documents}/${LONG}`, "long\n");

      await keep(CAREFUL);

      expect(disk.pathsUnder(documents)).toEqual(
        [
          "plan.md",
          "report.html",
          "reports/deep/table.html",
          LONG,
          "variants/terse/plan.md",
        ].toSorted(),
      );
      expect(disk.read(`${documents}/plan.md`)).toBe("careful plan\n");
      expect(disk.read(`${documents}/report.html`)).toBe("<h1>Report</h1>\n");
    });

    it("keeps what a judge changed in a document the winner left as it was", async () => {
      await start();
      disk.put(`${documents}/plan.md`, "the plan\n");
      await play(CAREFUL, { file: "c.ts", text: "c\n", plan: "the plan\n" });
      disk.put(`${documents}/plan.md`, "the plan, judged\n");

      await keep(CAREFUL);

      expect(disk.read(`${documents}/plan.md`)).toBe("the plan, judged\n");
      expect(disk.pathsUnder(documents)).toEqual(["plan.md"]);
    });

    it("keeps both documents when a judge and the winner wrote the same name, the judge's under a number, and once only when Keep runs again", async () => {
      await start();
      await playBoth();
      disk.put(`${documents}/plan.md`, "judged plan\n");
      disk.put(`${documents}/plan-2.md`, "already there\n");

      await keep(CAREFUL);
      kept.mockClear();
      await keep(CAREFUL);

      expect(disk.read(`${documents}/plan.md`)).toBe("careful plan\n");
      expect(disk.read(`${documents}/plan-2.md`)).toBe("already there\n");
      expect(disk.read(`${documents}/plan-3.md`)).toBe("judged plan\n");
      expect(disk.pathsUnder(documents)).toEqual([
        "plan-2.md",
        "plan-3.md",
        "plan.md",
        "variants/terse/plan.md",
      ]);
    });

    it("cuts a long name so that its number still fits in a file name", async () => {
      await start();
      disk.put(`${documents}/${LONG}`, "the winner's\n");
      await playBoth();
      disk.put(`${documents}/${LONG}`, "the judge's\n");

      await keep(CAREFUL);

      expect(disk.read(`${documents}/${LONG}`)).toBe("the winner's\n");
      expect(disk.read(`${documents}/${"r".repeat(250)}-2.md`)).toBe(
        "the judge's\n",
      );
    });

    it("removes a document the winner deleted, unless a judge changed it since", async () => {
      disk.put(`${documents}/old.md`, "old\n");
      disk.put(`${documents}/draft.md`, "draft\n");
      await start();
      await disk.remove(`${documents}/old.md`);
      await disk.remove(`${documents}/draft.md`);
      await play(CAREFUL, { file: "c.ts", text: "c\n", plan: "the plan\n" });
      disk.put(`${documents}/draft.md`, "judged draft\n");

      await keep(CAREFUL);

      expect(disk.pathsUnder(documents)).toEqual(["draft.md", "plan.md"]);
      expect(disk.read(`${documents}/draft.md`)).toBe("judged draft\n");
    });

    it("keeps the artifacts of every variant, in a folder too, and both of two with one name", async () => {
      await start();
      const terse = `${worktree}/.verdikt/runs/r1/try/terse`;
      disk.put(`${documents}/notes/terse.md`, "terse notes\n");
      await play(TERSE, { file: "t.ts", text: "t\n", plan: "terse plan\n" });
      await play(CAREFUL, { file: "c.ts", text: "c\n", plan: "the plan\n" });
      disk.put(`${terse}/plan.md`, "terse artifact\n");
      disk.put(`${terse}/charts/a.html`, "<svg></svg>\n");
      disk.put(
        `${worktree}/.verdikt/runs/r1/try/careful/summary.md`,
        "how careful went\n",
      );

      await keep(CAREFUL);

      expect(disk.pathsUnder(documents)).toEqual([
        "plan.md",
        "summary.md",
        "variants/terse/charts/a.html",
        "variants/terse/notes/terse.md",
        "variants/terse/plan-2.md",
        "variants/terse/plan.md",
      ]);
      expect(disk.read(`${documents}/variants/terse/plan.md`)).toBe(
        "terse artifact\n",
      );
      expect(disk.read(`${documents}/variants/terse/plan-2.md`)).toBe(
        "terse plan\n",
      );
    });

    it("puts the winner's artifact among the task's documents under its own name, what stood there under a number, and once only when Keep runs again", async () => {
      await start();
      await play(CAREFUL, { file: "c.ts", text: "c\n", plan: "the plan\n" });
      disk.put(
        `${worktree}/.verdikt/runs/r1/try/careful/plan.md`,
        "careful artifact\n",
      );

      await keep(CAREFUL);
      kept.mockClear();
      await keep(CAREFUL);

      expect(disk.pathsUnder(documents)).toEqual(["plan-2.md", "plan.md"]);
      expect(disk.read(`${documents}/plan.md`)).toBe("careful artifact\n");
      expect(disk.read(`${documents}/plan-2.md`)).toBe("the plan\n");
    });

    it("keeps both the document and the artifact the winner wrote under one name, the artifact's under a number", async () => {
      await start();
      await play(CAREFUL, {
        file: "c.ts",
        text: "c\n",
        plan: "careful plan\n",
      });
      disk.put(
        `${worktree}/.verdikt/runs/r1/try/careful/plan.md`,
        "careful artifact\n",
      );

      await keep(CAREFUL);

      expect(disk.pathsUnder(documents)).toEqual(["plan-2.md", "plan.md"]);
      expect(disk.read(`${documents}/plan.md`)).toBe("careful plan\n");
      expect(disk.read(`${documents}/plan-2.md`)).toBe("careful artifact\n");
    });

    describe("in a later run", () => {
      const CAREFUL_2 = variantPlaceOf("careful", "r2");
      const TERSE_2 = variantPlaceOf("terse", "r2");
      const THREAD = "0190a3c2-7b1e-7c00-8000-000000000101";

      async function firstRunKept(name: string): Promise<void> {
        const dir = variantDirOf(CAREFUL);
        disk.put(`${worktree}/${dir}/${name}`, "run 1, careful\n");
        disk.put(`${documents}/${name}`, "run 1, careful\n");
        vi.spyOn(
          bed.module.get(FlowService),
          "variantFolders",
        ).mockResolvedValue([
          { dir, kept: "kept", over: true },
          { dir: variantDirOf(TERSE), kept: "not-kept", over: true },
          { dir: variantDirOf(CAREFUL_2), kept: null, over: false },
          { dir: variantDirOf(TERSE_2), kept: null, over: false },
        ]);
        await start(TASK_ID, [CAREFUL_2, TERSE_2]);
      }

      async function commentOn(path: string): Promise<void> {
        await writeCommentThread(bed.module.get(CommandBus), {
          threadId: THREAD,
          taskId: TASK_ID,
          path,
          commentIds: ["0190a3c2-7b1e-7c00-8000-000000000102"],
        });
      }

      it("sets the version kept before aside under the variant it came from, with its comments, and files the others under their run, once only when Keep runs again", async () => {
        await firstRunKept("summary.md");
        write(CAREFUL_2, "run 2, careful\n");
        write(TERSE_2, "run 2, terse\n");
        await play(TERSE_2, { file: "t.ts", text: "t\n", plan: "the plan\n" });
        await commentOn(relative(`${documents}/summary.md`));

        await keep(TERSE_2, { losers: [CAREFUL_2] });
        kept.mockClear();
        await keep(TERSE_2, { losers: [CAREFUL_2] });

        expect(disk.pathsUnder(documents)).toEqual([
          "plan.md",
          "summary.md",
          "variants/careful/summary.md",
          "variants/careful@r2/summary.md",
        ]);
        expect(disk.read(`${documents}/summary.md`)).toBe("run 2, terse\n");
        expect(disk.read(`${documents}/variants/careful/summary.md`)).toBe(
          "run 1, careful\n",
        );
        await expect(commented()).resolves.toEqual([
          relative(`${documents}/variants/careful/summary.md`),
        ]);
      });

      it("keeps a document no variant wrote under a number", async () => {
        await firstRunKept("summary.md");
        write(TERSE_2, "run 2, terse\n");
        await play(TERSE_2, { file: "t.ts", text: "t\n", plan: "the plan\n" });
        disk.put(`${documents}/summary.md`, "judged\n");

        await keep(TERSE_2, { losers: [CAREFUL_2] });

        expect(disk.read(`${documents}/summary-2.md`)).toBe("judged\n");
      });

      it("gives the comments written on the kept variant to the document it becomes, one already there with the same text included", async () => {
        await firstRunKept("summary.md");
        write(TERSE_2, "run 1, careful\n");
        await play(TERSE_2, { file: "t.ts", text: "t\n", plan: "the plan\n" });
        await commentOn(`${variantDirOf(TERSE_2)}/summary.md`);

        await keep(TERSE_2, { losers: [CAREFUL_2] });

        await expect(commented()).resolves.toEqual([
          relative(`${documents}/summary.md`),
        ]);
      });

      it("gives the comments written on a variant not kept to the copy filed for it, and leaves them where they are under keep: none", async () => {
        await firstRunKept("summary.md");
        write(CAREFUL_2, "run 2, careful\n");
        await play(TERSE_2, { file: "t.ts", text: "t\n", plan: "the plan\n" });
        const written = `${variantDirOf(CAREFUL_2)}/summary.md`;
        await commentOn(written);

        await keep(TERSE_2, { losers: [CAREFUL_2], rule: "none" });
        await expect(commented()).resolves.toEqual([written]);

        kept.mockClear();
        await keep(TERSE_2, { losers: [CAREFUL_2] });
        await expect(commented()).resolves.toEqual([
          relative(`${documents}/variants/careful@r2/summary.md`),
        ]);
      });
    });

    it("fails the keep, and says so, when a document cannot be written", async () => {
      await start();
      await playBoth();
      disk.put(`${documents}/report.html`, "<h1>Report</h1>\n");
      vi.spyOn(disk, "copyFile").mockResolvedValue(false);

      await keep(CAREFUL);

      expect(kept).toHaveBeenCalledWith({
        runId: RUN_ID,
        seq: 4,
        outcome: {
          kind: "failed",
          reason: "The documents of the variants could not be written.",
        },
      });
      expect(disk.read(`${documents}/report.html`)).toBe("<h1>Report</h1>\n");
    });
  });

  it("adds nothing of the losers to the task's documents under keep: none, and leaves their work readable", async () => {
    await start();
    await play(CAREFUL, {
      file: "careful.ts",
      text: "c\n",
      plan: "careful plan\n",
    });
    await play(TERSE, { file: "terse.ts", text: "t\n", plan: "terse plan\n" });

    await keep(CAREFUL, { rule: "none" });

    expect(disk.pathsUnder(`${documents}/variants`)).toEqual([]);
    expect(bed.git.refsOf(worktree)).toContain(`${REFS}/terse`);
  });

  it("answers a conflict with its paths when the worktree changed what the winner changed", async () => {
    await start();
    await play(CAREFUL, {
      file: "app.ts",
      text: "careful\n",
      plan: "careful plan\n",
    });
    bed.git.filesOf(worktree).set("app.ts", "the user's\n");

    await keep(CAREFUL);

    expect(kept).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 4,
      outcome: { kind: "conflict", paths: ["app.ts"] },
    });
    expect(bed.git.filesOf(worktree).get("app.ts")).toBe("the user's\n");
  });

  it("says the code of a kept result is gone, rather than saying it kept it", async () => {
    await start();

    await keep(CAREFUL, { keptResult: true });

    expect(kept).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 4,
      outcome: {
        kind: "failed",
        reason:
          "Verdikt no longer holds the code of careful, which an earlier run made, so it cannot be put in the worktree.",
      },
    });
    expect([...bed.git.filesOf(worktree).keys()]).toEqual(["app.ts"]);
  });

  it("finishes a keep Verdikt quit in the middle of writing, from the worktree as it was before", async () => {
    await start();
    await play(CAREFUL, {
      file: "careful.ts",
      text: "careful\n",
      plan: "careful plan\n",
    });
    const quitting = vi
      .spyOn(bed.module.get(FlowService), "isQuitting")
      .mockReturnValue(true);
    const cut = vi
      .spyOn(bed.git, "writeTree")
      .mockImplementationOnce(({ root }) => {
        bed.git.filesOf(root).set("careful.ts", "car");
        return Promise.resolve(false);
      });
    await keep(CAREFUL);
    expect(cut).toHaveBeenCalledOnce();
    quitting.mockReturnValue(false);
    kept.mockClear();

    await keep(CAREFUL);

    expect(kept).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: { kind: "kept" } }),
    );
    expect(bed.git.filesOf(worktree).get("careful.ts")).toBe("careful\n");
    expect(disk.read(`${documents}/plan.md`)).toBe("careful plan\n");
    expect(bed.git.refsOf(worktree)).toEqual([
      `${REFS}/careful`,
      `${REFS}/start`,
    ]);
  });

  it("leaves no marker of a keep that ends while Verdikt quits", async () => {
    await start();
    await play(CAREFUL, {
      file: "careful.ts",
      text: "careful\n",
      plan: "careful plan\n",
    });
    vi.spyOn(bed.module.get(FlowService), "isQuitting").mockReturnValue(true);

    await keep(CAREFUL);

    expect(bed.git.refsOf(worktree)).toEqual([
      `${REFS}/careful`,
      `${REFS}/start`,
    ]);
  });

  it("keeps what the user changed between a keep git failed and its retry", async () => {
    await start();
    await play(CAREFUL, {
      file: "careful.ts",
      text: "careful\n",
      plan: "careful plan\n",
    });
    vi.spyOn(bed.git, "writeTree").mockResolvedValueOnce(false);
    await keep(CAREFUL);
    kept.mockClear();
    bed.git.filesOf(worktree).set("app.ts", "mine\n");

    await keep(CAREFUL);

    expect(bed.git.filesOf(worktree).get("app.ts")).toBe("mine\n");
    expect(bed.git.filesOf(worktree).get("careful.ts")).toBe("careful\n");
  });

  it("fails to keep a winner played in this run that has no ref", async () => {
    await start();

    await keep(CAREFUL);

    expect(kept).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 4,
      outcome: {
        kind: "failed",
        reason: "The kept variant careful has no snapshot to merge.",
      },
    });
    expect([...bed.git.filesOf(worktree).keys()]).toEqual(["app.ts"]);
  });

  it("fails to keep when the answer names no variant of the step", async () => {
    await start();

    await keep(null);

    expect(kept).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 4,
      outcome: {
        kind: "failed",
        reason: "The answer names none of the variants of this step.",
      },
    });
  });

  it("fails to keep, and says so, when git cannot write the winner into the worktree", async () => {
    await start();
    await play(CAREFUL, { file: "c.ts", text: "c\n", plan: "p\n" });
    vi.spyOn(bed.module.get(GitService), "writeTree").mockResolvedValue(false);

    await keep(CAREFUL);

    expect(kept).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 4,
      outcome: {
        kind: "failed",
        reason: "Git could not write the kept variant into the worktree.",
      },
    });
  });

  it("snapshots the start of a task whose worktree is still being made once that worktree is ready", async () => {
    const other = "0190a3c2-7b1e-7c00-8000-0000000000fe";
    bed.events.publish(
      new FlowVariantsStartingEvent({
        runId: RUN_ID,
        taskId: other,
        seq: 1,
        variantStep: variantStep(),
        places: [CAREFUL, TERSE],
      }),
    );

    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      id: other,
      orgId: null,
      prompt: "Fix the signup",
      session: firstSessionOf(other),
    });

    await vi.waitFor(() => {
      expect(ready).toHaveBeenCalledWith({
        runId: RUN_ID,
        seq: 1,
        outcome: { kind: "start", commit: expect.any(String) },
      });
    });
    expect(ready).toHaveBeenCalledTimes(1);
  });

  describe("a task whose worktree is not made yet", () => {
    const other = "0190a3c2-7b1e-7c00-8000-0000000000fd";
    const NO_WORKTREE = {
      kind: "failed",
      reason: "The task's worktree could not be made, so no variant started.",
    };

    function startOther(seq = 1): void {
      bed.events.publish(
        new FlowVariantsStartingEvent({
          runId: RUN_ID,
          taskId: other,
          seq,
          variantStep: variantStep(),
          places: [CAREFUL, TERSE],
        }),
      );
    }

    async function createOther(): Promise<void> {
      await createFlowTask(bed, {
        startRef: null,
        inputs: null,
        from: "base",
        id: other,
        orgId: null,
        prompt: "Fix the signup",
        session: firstSessionOf(other),
      });
    }

    it("fails the start of the variants with a reason when the worktree failed before they asked", async () => {
      vi.spyOn(bed.git, "addWorktree").mockResolvedValue("unknown");
      await createOther();
      const worktrees = bed.module.get(WorktreeService);
      await vi.waitUntil(async () => worktrees.failureOf(other));

      startOther();

      await vi.waitFor(() => {
        expect(ready).toHaveBeenCalledWith({
          runId: RUN_ID,
          seq: 1,
          outcome: NO_WORKTREE,
        });
      });
    });

    it("fails the start of the variants with a reason when the worktree fails while they wait", async () => {
      vi.spyOn(bed.git, "addWorktree").mockResolvedValue("unknown");
      startOther();

      await createOther();

      await vi.waitFor(() => {
        expect(ready).toHaveBeenCalledWith({
          runId: RUN_ID,
          seq: 1,
          outcome: NO_WORKTREE,
        });
      });
      expect(ready).toHaveBeenCalledTimes(1);
    });

    it("fails the start of the variants with a reason when their task goes off while they wait", async () => {
      startOther();
      bed.events.publish(new TaskStateChangedEvent(other, "off"));

      await vi.waitFor(() => {
        expect(ready).toHaveBeenCalledWith({
          runId: RUN_ID,
          seq: 1,
          outcome: {
            kind: "failed",
            reason:
              "The task was turned off before its worktree was ready, so no variant started.",
          },
        });
      });
      await createOther();
      startOther(2);

      await vi.waitFor(() => {
        expect(ready).toHaveBeenCalledTimes(2);
      });
      expect(ready.mock.calls.map(([{ seq }]) => seq)).toEqual([1, 2]);
    });

    it("drops the wait without an answer when its run stops, so the worktree made later starts nothing for it", async () => {
      startOther();
      bed.events.publish(
        new FlowRunStoppedEvent({ runId: RUN_ID, taskId: other }),
      );

      await createOther();
      startOther(2);

      await vi.waitFor(() => {
        expect(ready).toHaveBeenCalled();
      });
      expect(ready.mock.calls.map(([{ seq }]) => seq)).toEqual([2]);
    });
  });

  it("shares the folder of a task that works in the repo's own checkout", async () => {
    const other = "0190a3c2-7b1e-7c00-8000-0000000000ff";
    await bed.module.get(WorktreeService).onCheckout(
      {
        taskId: other,
        repoId: bed.repoId,
        folder: FLOW_BED_ROOT,
        branch: "main",
      },
      () => Promise.resolve(),
    );

    await start(other);
    await play(CAREFUL, {
      file: "c.ts",
      text: "c\n",
      plan: "p\n",
      taskId: other,
    });
    await keep(CAREFUL, { taskId: other });

    expect(ready).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 1,
      outcome: { kind: "shared" },
    });
    expect(setAside).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 2,
      outcome: { kind: "set-aside" },
    });
    expect(kept).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 4,
      outcome: { kind: "kept" },
    });
    expect(bed.git.refsOf(worktree)).toEqual([]);
  });

  it("sets nothing aside and keeps nothing for variants that share a worktree made after they started", async () => {
    await play(CAREFUL, { file: "c.ts", text: "c\n", plan: "p\n" });
    await keep(CAREFUL);

    expect(setAside).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 2,
      outcome: { kind: "set-aside" },
    });
    expect(kept).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 4,
      outcome: { kind: "kept" },
    });
    expect(bed.git.filesOf(worktree).get("c.ts")).toBe("c\n");
    expect(bed.git.refsOf(worktree)).toEqual([]);
  });

  it("puts the worktree back to the start when the variant's files cannot be set aside after its ref was written", async () => {
    await start();
    vi.spyOn(disk, "write").mockResolvedValue(false);

    await play(CAREFUL, { file: "c.ts", text: "c\n", plan: "careful plan\n" });

    expect(setAside).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 2,
      outcome: {
        kind: "failed",
        reason: "The files of the variant could not be set aside.",
      },
    });
    expect(bed.git.refsOf(worktree)).toContain(`${REFS}/careful`);
    expect([...bed.git.filesOf(worktree).keys()]).toEqual(["app.ts"]);
    expect(disk.read(`${documents}/plan.md`)).toBe("the plan\n");
  });

  it("does not set a variant aside when the documents of the task could not be copied, since a keep would take the missing ones for deleted", async () => {
    await start();
    vi.spyOn(disk, "replace").mockResolvedValueOnce(false);

    await play(CAREFUL, { file: "c.ts", text: "c\n", plan: "careful plan\n" });

    expect(setAside).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 2,
      outcome: {
        kind: "failed",
        reason: "The documents of the task could not be set aside.",
      },
    });
    expect(bed.git.refsOf(worktree)).toContain(`${REFS}/careful`);
    expect([...bed.git.filesOf(worktree).keys()]).toEqual(["app.ts"]);
    expect(disk.read(`${documents}/plan.md`)).toBe("the plan\n");
  });

  it("leaves the variant's work in the worktree when git cannot write its ref", async () => {
    await start();
    vi.spyOn(bed.module.get(GitService), "setRef").mockResolvedValue(false);

    await play(CAREFUL, { file: "c.ts", text: "c\n", plan: "p\n" });

    expect(setAside).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 2,
      outcome: {
        kind: "failed",
        reason: `Git could not write the ref ${REFS}/careful.`,
      },
    });
    expect(bed.git.filesOf(worktree).get("c.ts")).toBe("c\n");
  });

  it("says the worktree is not back at the start when git cannot move it there", async () => {
    await start();
    vi.spyOn(bed.module.get(GitService), "resetHead").mockResolvedValue(false);

    await play(CAREFUL, { file: "c.ts", text: "c\n", plan: "p\n" });

    expect(setAside).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 2,
      outcome: {
        kind: "failed",
        reason: "Git could not put the worktree back to the start snapshot.",
      },
    });
  });
});
