import { ListWorktreeFilesQuery } from "@repo/core/modules/document/queries/list-worktree-files/list-worktree-files.query";
import { ListWorktreeFilesQueryHandler } from "@repo/core/modules/document/queries/list-worktree-files/list-worktree-files.query-handler";
import { WorktreeFileListService } from "@repo/core/modules/document/services/worktree-file-list/worktree-file-list.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = documentTaskId(1);
const SLUG = "fix-the-login";

describe("ListWorktreeFilesQueryHandler", () => {
  let bed: DocumentBed;
  let handler: ListWorktreeFilesQueryHandler;

  function list(taskId = TASK_ID) {
    return handler.execute(new ListWorktreeFilesQuery({ taskId }));
  }

  function callsOf(taskId: string): number {
    return bed.files.calls.filter((call) => call.taskId === taskId).length;
  }

  beforeEach(async () => {
    bed = await bootDocuments();
    handler = new ListWorktreeFilesQueryHandler(
      bed.module.get(WorktreeFileListService),
    );
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("waits for the first scan, then answers from memory at once and scans again behind", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    bed.files.plant(bed.worktreeOf(SLUG), ["src/a.ts", "README.md"]);

    const first = await list();
    bed.files.plant(bed.worktreeOf(SLUG), ["src/a.ts", "README.md", "b.ts"]);
    const release = bed.files.hold();
    const second = await list();
    release();

    expect(first).toEqual({
      files: ["README.md", "src/a.ts"],
      truncated: false,
      next: first.next,
    });
    expect(first.next).toBeGreaterThan(0);
    expect(second).toEqual(first);
    await vi.waitFor(async () => {
      expect((await list()).files).toEqual(["README.md", "b.ts", "src/a.ts"]);
    });
  });

  it("runs one scan at a time for a task, and one more for what was asked meanwhile", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    bed.files.plant(bed.worktreeOf(SLUG), ["a.ts"]);
    const release = bed.files.hold();

    const first = list();
    const second = list();
    const third = list();
    await vi.waitFor(() => {
      expect(callsOf(TASK_ID)).toBe(1);
    });
    release();

    await expect(Promise.all([first, second, third])).resolves.toHaveLength(3);
    expect(callsOf(TASK_ID)).toBe(2);
  });

  it("keeps the same cursor when a scan finds the same list", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    bed.files.plant(bed.worktreeOf(SLUG), ["a.ts"]);

    const first = await list();
    await bed.documents.rescan(TASK_ID);

    await expect(list()).resolves.toEqual(first);
  });

  it("keeps the last list when a scan fails, and logs it", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    bed.files.plant(bed.worktreeOf(SLUG), ["a.ts"]);
    const first = await list();

    bed.files.answer(TASK_ID, null);
    await bed.documents.rescan(TASK_ID);

    await expect(list()).resolves.toEqual(first);
    expect(bed.logger.messages("warn")).toContain(
      "the files of a worktree could not be listed",
    );
  });

  it("fails when the first scan of a ready worktree fails", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    bed.files.answer(TASK_ID, null);

    await expect(list()).rejects.toThrow(
      "the files of the worktree could not be listed",
    );
  });

  it("logs a scan that threw, and fails when it was the first", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    vi.spyOn(bed.files, "list").mockRejectedValueOnce(new Error("boom"));

    await expect(list()).rejects.toThrow(
      "the files of the worktree could not be listed",
    );
    expect(bed.logger.messages("error")).toContain(
      "the files of a worktree could not be listed",
    );
  });

  it("lists nothing, at cursor 0, for a task whose worktree is not ready", async () => {
    await expect(list()).resolves.toEqual({
      files: [],
      truncated: false,
      next: 0,
    });
    expect(bed.files.calls).toEqual([]);
  });

  it("lists the files of a task that is off, as when it is on", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    bed.files.plant(bed.worktreeOf(SLUG), ["package.json", "src/a.ts"]);
    await bed.turnTask({ index: 1, state: "off" });

    await expect(list()).resolves.toMatchObject({
      files: ["package.json", "src/a.ts"],
      truncated: false,
    });
  });

  it("keeps the list of a task turned off, and scans it again on demand and on a rescan", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    bed.files.plant(bed.worktreeOf(SLUG), ["a.ts"]);
    const first = await list();

    await bed.turnTask({ index: 1, state: "off" });
    bed.files.plant(bed.worktreeOf(SLUG), ["a.ts", "b.ts"]);
    const kept = await list();
    await bed.settled();
    const scanned = await list();
    bed.files.plant(bed.worktreeOf(SLUG), ["a.ts", "b.ts", "c.ts"]);
    await bed.documents.rescan(TASK_ID);

    expect(kept).toEqual(first);
    expect(scanned.files).toEqual(["a.ts", "b.ts"]);
    expect((await list()).files).toEqual(["a.ts", "b.ts", "c.ts"]);
  });

  it("keeps the list a scan brings back after its task was turned off", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    bed.files.plant(bed.worktreeOf(SLUG), ["a.ts"]);
    const release = bed.files.hold();
    const first = list();
    await vi.waitFor(() => {
      expect(callsOf(TASK_ID)).toBe(1);
    });

    await bed.turnTask({ index: 1, state: "off" });
    release();

    await expect(first).resolves.toMatchObject({ files: ["a.ts"] });
    await expect(list()).resolves.toMatchObject({ files: ["a.ts"] });
  });

  it("lists nothing once the worktree of a listed task is gone, as after an archive", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    bed.files.plant(bed.worktreeOf(SLUG), ["a.ts"]);
    const first = await list();
    const worktrees = bed.module.get(WorktreeService);
    vi.spyOn(worktrees, "listFiles").mockResolvedValue(null);
    vi.spyOn(worktrees, "placeOf").mockResolvedValue(null);

    await bed.turnTask({ index: 1, state: "off" });
    await bed.documents.rescan(TASK_ID);
    const gone = await list();

    expect(gone.files).toEqual([]);
    expect(gone.next).toBeGreaterThan(first.next);
  });

  it("keeps the lists of eight tasks nobody looks at, and forgets the oldest", async () => {
    for (let index = 1; index <= 9; index += 1) {
      await bed.createTask({ index, title: `Task ${String(index)}` });
      bed.files.answer(documentTaskId(index), {
        files: [`task-${String(index)}.ts`],
        truncated: false,
      });
      await list(documentTaskId(index));
    }
    bed.files.answer(documentTaskId(1), {
      files: ["new.ts"],
      truncated: false,
    });
    bed.files.answer(documentTaskId(2), {
      files: ["new.ts"],
      truncated: false,
    });
    const release = bed.files.hold();

    const kept = await list(documentTaskId(2));
    const forgotten = list(documentTaskId(1));
    release();

    expect(kept.files).toEqual(["task-2.ts"]);
    expect((await forgotten).files).toEqual(["new.ts"]);
  });
});
