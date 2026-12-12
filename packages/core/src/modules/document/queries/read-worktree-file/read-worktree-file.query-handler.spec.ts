import { FileKindDomainService } from "@repo/core/modules/document/domain/services/file-kind/file-kind.domain-service";
import { ReadWorktreeFileQuery } from "@repo/core/modules/document/queries/read-worktree-file/read-worktree-file.query";
import { ReadWorktreeFileQueryHandler } from "@repo/core/modules/document/queries/read-worktree-file/read-worktree-file.query-handler";
import { FileContentService } from "@repo/core/modules/document/services/file-content/file-content.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ROOT = "/code/platform";
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const WORKTREE = "/fake/home/Verdikt/worktrees/platform/fix-the-login";
const AT = new Date("2026-11-10T08:00:00.000Z");

describe("ReadWorktreeFileQueryHandler", () => {
  let bed: TaskCreationBed;
  let handler: ReadWorktreeFileQueryHandler;
  let contents: FileContentService;

  function read(path: string) {
    return handler.execute(
      new ReadWorktreeFileQuery({ taskId: TASK_ID, path }),
    );
  }

  beforeEach(async () => {
    bed = await bootTaskCreation();
    const repo = await bed.addRepo({ root: ROOT, userName: "Ada Lovelace" });
    const worktrees = bed.module.get(WorktreeService);
    await worktrees.create(
      {
        taskId: TASK_ID,
        repoId: repo.id,
        repoRoot: ROOT,
        repoName: "platform",
        title: "Fix the login",
        prompt: "Fix the login",
      },
      () => Promise.resolve(),
    );
    contents = new FileContentService(worktrees, new FileKindDomainService());
    handler = new ReadWorktreeFileQueryHandler(contents);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("reads a file of the worktree by its path, as text", async () => {
    bed.disk.writeFile({
      path: `${WORKTREE}/src/app.ts`,
      content: "export const a = 1;\n",
      at: AT,
    });

    await expect(read("src/app.ts")).resolves.toMatchObject({
      kind: "text",
      size: 20,
      modifiedAt: "2026-11-10T08:00:00.000Z",
      content: "export const a = 1;\n",
      tooLarge: false,
    });
  });

  it("reads the documents of the task folder by their path too", async () => {
    await expect(
      read(".verdikt/tasks/fix-the-login/task.md"),
    ).resolves.toMatchObject({ kind: "markdown", content: "Fix the login" });
  });

  it("reads nothing for a path that leaves the worktree, as for one that is not there", async () => {
    bed.disk.writeFile({
      path: "/fake/home/Verdikt/worktrees/platform/secret.md",
      content: "secret",
    });

    await expect(read("../secret.md")).resolves.toBeNull();
    await expect(read("src/gone.ts")).resolves.toBeNull();
  });

  it.each([
    { what: "a Markdown document", path: "notes/plan.md", text: "# Plan\n" },
    { what: "an HTML page", path: "notes/report.html", text: "<h1>Hi</h1>" },
    { what: "an image", path: "notes/logo.png", text: "\u0000PNG" },
  ])(
    "reads $what from its bytes as it reads it from the worktree",
    async ({ path, text }) => {
      const bytes = new TextEncoder().encode(text);
      bed.disk.writeBytes({ path: `${WORKTREE}/${path}`, bytes, at: AT });

      await expect(
        contents.fileOf({ path, bytes, modifiedAt: AT }),
      ).resolves.toEqual(await read(path));
    },
  );

  it("says a content past 5 MiB is too large, from its bytes too", async () => {
    const bytes = new Uint8Array(5 * 1024 * 1024 + 1).fill(0x61);
    bed.disk.writeBytes({ path: `${WORKTREE}/big.md`, bytes, at: AT });

    const fromWorktree = await read("big.md");
    await expect(
      contents.fileOf({ path: "big.md", bytes, modifiedAt: AT }),
    ).resolves.toEqual(fromWorktree);
    expect(fromWorktree).toMatchObject({ tooLarge: true, content: null });
  });
});
