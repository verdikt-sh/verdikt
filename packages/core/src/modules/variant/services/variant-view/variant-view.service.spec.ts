import { VariantViewService } from "@repo/core/modules/variant/services/variant-view/variant-view.service";
import {
  bootVariants,
  CAREFUL,
  TERSE,
  VARIANT_TASK_ID as TASK_ID,
  type VariantBed,
} from "@repo/core/test-utils/variant-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const DIR = ".verdikt/runs/r1/try";
const REFS = `refs/verdikt/runs/${TASK_ID}/r1/try`;
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-0000000000ff";

function dirOf(slug: string): { key: string; folder: string; slug: string } {
  return { key: "r1", folder: "try", slug };
}

function fileOf(
  slug: string,
  file: string,
): { key: string; folder: string; slug: string; file: string } {
  return { ...dirOf(slug), file };
}

describe("VariantViewService", () => {
  let variants: VariantBed;
  let view: VariantViewService;

  beforeEach(async () => {
    variants = await bootVariants();
    view = variants.bed.module.get(VariantViewService);
    variants.bed.git.filesOf(variants.worktree).set("old.ts", "old\n");
    await variants.start();
  });

  afterEach(async () => {
    await variants.bed.module.close();
  });

  async function playCareful(text = "a\nb\n"): Promise<void> {
    const files = variants.bed.git.filesOf(variants.worktree);
    files.delete("old.ts");
    files.set("app.ts", "start\nmore\n");
    await variants.play(CAREFUL, {
      file: "careful.ts",
      text,
      plan: "careful plan\n",
    });
    variants.disk.put(
      `${variants.worktree}/${DIR}/careful/notes.txt`,
      "artifact\n",
    );
  }

  it("lists what a variant changed since the start, with its ref and its artifacts", async () => {
    await playCareful();

    const changes = await view.changes({
      taskId: TASK_ID,
      dir: dirOf("careful"),
    });

    expect(changes).toEqual({
      ref: `${REFS}/careful`,
      added: 3,
      removed: 1,
      files: [
        { path: "app.ts", change: "modified", added: 1, removed: 0 },
        { path: "careful.ts", change: "added", added: 2, removed: 0 },
        { path: "old.ts", change: "deleted", added: 0, removed: 1 },
      ],
      artifacts: [
        {
          name: "notes.txt",
          path: `${DIR}/careful/notes.txt`,
          bytes: 9,
          at: expect.any(String),
        },
        {
          name: "plan.md",
          path: `${DIR}/careful/documents/plan.md`,
          bytes: 13,
          at: expect.any(String),
        },
      ],
    });
  });

  it("counts none of the task's documents among the files a variant changed", async () => {
    const folder = variants.documents.slice(variants.worktree.length + 1);
    variants.bed.git
      .filesOf(variants.worktree)
      .set(`${folder}/task.md`, "# Task\n");
    await variants.play(TERSE, {
      file: "terse.ts",
      text: "t\n",
      plan: "terse plan\n",
    });

    const changes = await view.changes({
      taskId: TASK_ID,
      dir: dirOf("terse"),
    });

    expect(changes).toMatchObject({ added: 1, removed: 0 });
    expect(changes?.files.map(({ path }) => path)).toEqual(["terse.ts"]);
    expect(changes?.artifacts.map(({ name }) => name)).toEqual(["plan.md"]);
  });

  it("lists no artifact for a variant that wrote none and left the documents as they were", async () => {
    await variants.play(TERSE, {
      file: "terse.ts",
      text: "t\n",
      plan: "the plan\n",
    });

    const changes = await view.changes({
      taskId: TASK_ID,
      dir: dirOf("terse"),
    });

    expect(changes?.artifacts).toEqual([]);
    expect(changes?.files).toEqual([
      { path: "terse.ts", change: "added", added: 1, removed: 0 },
    ]);
  });

  it("keeps the artifacts of a variant not kept, without its ref or its files", async () => {
    await playCareful();
    await variants.play(TERSE, {
      file: "terse.ts",
      text: "t\n",
      plan: "the plan\n",
    });
    await variants.keep(TERSE);

    const changes = await view.changes({
      taskId: TASK_ID,
      dir: dirOf("careful"),
    });

    expect(changes?.ref).toBeNull();
    expect(changes?.files).toEqual([]);
    expect(changes?.artifacts.map((artifact) => artifact.name)).toEqual([
      "notes.txt",
      "plan.md",
    ]);
  });

  it("knows no variant that has neither a ref nor a folder, nor the start, nor a folder the host could not read", async () => {
    await playCareful();

    for (const dir of [dirOf("quick"), dirOf("start"), null]) {
      expect(await view.changes({ taskId: TASK_ID, dir })).toBeNull();
    }
    expect(
      await view.changes({ taskId: OTHER_TASK, dir: dirOf("careful") }),
    ).toBeNull();
  });

  it("diffs one changed file of a variant against the start, line by line", async () => {
    await playCareful();

    const diff = await view.fileDiff({
      taskId: TASK_ID,
      dir: dirOf("careful"),
      path: "app.ts",
    });

    expect(diff).toEqual({
      added: 1,
      removed: 0,
      lines: [
        { change: "same", before: 1, after: 1, text: "start" },
        { change: "added", before: null, after: 2, text: "more" },
      ],
    });
  });

  it("diffs a deleted file as removed lines, and knows no file the variant did not change", async () => {
    await playCareful();

    const deleted = await view.fileDiff({
      taskId: TASK_ID,
      dir: dirOf("careful"),
      path: "old.ts",
    });
    const untouched = await view.fileDiff({
      taskId: TASK_ID,
      dir: dirOf("quick"),
      path: "app.ts",
    });

    expect(deleted).toEqual({
      added: 0,
      removed: 1,
      lines: [{ change: "removed", before: 1, after: null, text: "old" }],
    });
    expect(untouched).toBeNull();
    expect(
      await view.fileDiff({
        taskId: TASK_ID,
        dir: dirOf("careful"),
        path: "nowhere.ts",
      }),
    ).toBeNull();
  });

  it("shows a binary file as a diff without lines", async () => {
    await playCareful("\u0000binary");

    const diff = await view.fileDiff({
      taskId: TASK_ID,
      dir: dirOf("careful"),
      path: "careful.ts",
    });

    expect(diff).toEqual({ added: 0, removed: 0, lines: [] });
  });

  it("compares the same artifact of two variants, and a file one of them lacks", async () => {
    await playCareful();
    await variants.play(TERSE, {
      file: "terse.ts",
      text: "t\n",
      plan: "terse plan\n",
    });

    const both = await view.compare({
      taskId: TASK_ID,
      left: fileOf("careful", "documents/plan.md"),
      right: fileOf("terse", "documents/plan.md"),
    });
    const lacking = await view.compare({
      taskId: TASK_ID,
      left: fileOf("careful", "notes.txt"),
      right: fileOf("terse", "notes.txt"),
    });

    expect(both).toEqual({
      added: 1,
      removed: 1,
      lines: [
        { change: "removed", before: 1, after: null, text: "careful plan" },
        { change: "added", before: null, after: 1, text: "terse plan" },
      ],
    });
    expect(lacking).toEqual({
      added: 0,
      removed: 1,
      lines: [{ change: "removed", before: 1, after: null, text: "artifact" }],
    });
  });

  it("compares nothing the host could not read, nothing of the start, and nothing for a task without a worktree", async () => {
    await playCareful();

    expect(
      await view.compare({
        taskId: TASK_ID,
        left: null,
        right: fileOf("careful", "notes.txt"),
      }),
    ).toBeNull();
    expect(
      await view.compare({
        taskId: TASK_ID,
        left: fileOf("start", "notes.txt"),
        right: fileOf("careful", "notes.txt"),
      }),
    ).toBeNull();
    expect(
      await view.compare({
        taskId: OTHER_TASK,
        left: fileOf("careful", "notes.txt"),
        right: fileOf("terse", "notes.txt"),
      }),
    ).toBeNull();
  });
});
