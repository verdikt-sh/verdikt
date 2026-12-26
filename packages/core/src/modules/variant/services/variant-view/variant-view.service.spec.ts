import {
  type VariantChanges,
  VariantViewService,
} from "@repo/core/modules/variant/services/variant-view/variant-view.service";
import {
  bootVariants,
  CAREFUL,
  TERSE,
  VARIANT_TASK_ID as TASK_ID,
  type VariantBed,
} from "@repo/core/test-utils/variant-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DIR = ".verdikt/runs/r1/try";
const STEP = { key: "r1", folder: "try" };
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-0000000000ff";

function dirOf(slug: string): { key: string; folder: string; slug: string } {
  return { key: "r1", folder: "try", slug };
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

  async function changesOf(slug: string): Promise<VariantChanges | null> {
    const read = await view.step({ taskId: TASK_ID, step: STEP });
    return read?.variants.find((variant) => variant.slug === slug) ?? null;
  }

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

  it("lists what a variant changed since the start, with its artifacts", async () => {
    await playCareful();

    const changes = await changesOf("careful");

    expect(changes).toEqual({
      slug: "careful",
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

    const changes = await changesOf("terse");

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

    const changes = await changesOf("terse");

    expect(changes?.artifacts).toEqual([]);
    expect(changes?.files).toEqual([
      { path: "terse.ts", change: "added", added: 1, removed: 0 },
    ]);
  });

  it("still reads the files and the artifacts of a variant not kept", async () => {
    await playCareful();
    await variants.play(TERSE, {
      file: "terse.ts",
      text: "t\n",
      plan: "the plan\n",
    });
    await variants.keep(TERSE);

    const changes = await changesOf("careful");

    expect(changes?.files.map(({ path }) => path)).toEqual(
      expect.arrayContaining(["app.ts"]),
    );
    expect(changes?.artifacts.map((artifact) => artifact.name)).toEqual([
      "notes.txt",
      "plan.md",
    ]);
  });

  it("lists neither a variant that has no ref and no artifact nor the start, and reads nothing without a step or a worktree", async () => {
    await playCareful();

    const read = await view.step({ taskId: TASK_ID, step: STEP });

    expect(read?.fromStart).toBe(true);
    expect(read?.variants.map(({ slug }) => slug)).toEqual(["careful"]);
    expect(await view.step({ taskId: TASK_ID, step: null })).toBeNull();
    expect(await view.step({ taskId: OTHER_TASK, step: STEP })).toBeNull();
  });

  it("lists an artifact a variant wrote in a folder", async () => {
    await playCareful();
    variants.disk.put(
      `${variants.worktree}/${DIR}/careful/charts/a.html`,
      "a\n",
    );

    expect((await changesOf("careful"))?.artifacts).toContainEqual(
      expect.objectContaining({
        name: "charts/a.html",
        path: `${DIR}/careful/charts/a.html`,
      }),
    );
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

  it("lists the documents written in the task since the variants started, in a folder too, and none of those that stayed as they were", async () => {
    variants.disk.put(`${variants.documents}/task.md`, "# Task\n");
    await playCareful();
    const before = await view.step({ taskId: TASK_ID, step: STEP });
    variants.disk.put(`${variants.documents}/report.html`, "<h1>R</h1>\n");
    variants.disk.put(`${variants.documents}/reports/table.html`, "<b></b>\n");
    variants.disk.put(`${variants.documents}/plan.md`, "judged plan\n");
    variants.disk.put(`${variants.documents}/.DS_Store`, "x");

    const after = await view.step({ taskId: TASK_ID, step: STEP });

    const folder = variants.documents.slice(variants.worktree.length + 1);
    expect(before?.documents).toEqual([]);
    expect(
      after?.documents.map(({ name, path, bytes }) => ({ name, path, bytes })),
    ).toEqual([
      { name: "plan.md", path: `${folder}/plan.md`, bytes: 12 },
      { name: "report.html", path: `${folder}/report.html`, bytes: 11 },
      {
        name: "reports/table.html",
        path: `${folder}/reports/table.html`,
        bytes: 8,
      },
    ]);
  });

  it("says when there is no start to tell the changes and the documents from", async () => {
    await playCareful();
    vi.spyOn(variants.bed.git, "commitOf").mockResolvedValue(null);
    variants.disk.put(`${variants.documents}/report.html`, "<h1>R</h1>\n");

    const read = await view.step({ taskId: TASK_ID, step: STEP });

    expect(read).toMatchObject({
      fromStart: false,
      documents: [],
      variants: [{ slug: "careful", files: [] }],
    });
  });
});
