import { FileKindDomainService } from "@repo/core/modules/document/domain/services/file-kind/file-kind.domain-service";
import { ReadDocumentQuery } from "@repo/core/modules/document/queries/read-document/read-document.query";
import { ReadDocumentQueryHandler } from "@repo/core/modules/document/queries/read-document/read-document.query-handler";
import { FileContentService } from "@repo/core/modules/document/services/file-content/file-content.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ROOT = "/code/platform";
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const FOLDER =
  "/fake/home/Verdikt/worktrees/platform/fix-the-login/.verdikt/tasks/fix-the-login";
const AT = new Date("2026-11-10T08:00:00.000Z");
const PLAN_SHA256 =
  "1ee55b7ae632bd99dfea4f2d791ff06b1119975e96d4f822050923e7499f44cb";

describe("ReadDocumentQueryHandler", () => {
  let bed: TaskCreationBed;
  let handler: ReadDocumentQueryHandler;

  function read(name: string) {
    return handler.execute(new ReadDocumentQuery({ taskId: TASK_ID, name }));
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
    const kinds = new FileKindDomainService();
    handler = new ReadDocumentQueryHandler(
      new FileContentService(worktrees, kinds),
    );
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("reads a document of the task folder whole, with its kind, size, date and fingerprint", async () => {
    bed.disk.writeFile({
      path: `${FOLDER}/plan.md`,
      content: "# Plan",
      at: AT,
    });

    await expect(read("plan.md")).resolves.toEqual({
      kind: "markdown",
      size: 6,
      modifiedAt: "2026-11-10T08:00:00.000Z",
      content: "# Plan",
      fingerprint: PLAN_SHA256,
      tooLarge: false,
    });
  });

  it("keeps the fingerprint of a document written again the same, and changes it with its content", async () => {
    bed.disk.writeFile({ path: `${FOLDER}/plan.md`, content: "# Plan" });
    const first = await read("plan.md");
    bed.disk.writeFile({
      path: `${FOLDER}/plan.md`,
      content: "# Plan",
      at: AT,
    });
    const again = await read("plan.md");
    bed.disk.writeFile({ path: `${FOLDER}/plan.md`, content: "# Plan 2" });
    const changed = await read("plan.md");

    expect(again?.fingerprint).toBe(first?.fingerprint);
    expect(changed?.fingerprint).not.toBe(first?.fingerprint);
  });

  it("gives no content for a document over 5 MiB, and says it is too large", async () => {
    bed.disk.writeFile({
      path: `${FOLDER}/huge.md`,
      content: "#".repeat(5 * 1024 * 1024 + 1),
      at: AT,
    });

    await expect(read("huge.md")).resolves.toEqual({
      kind: "markdown",
      size: 5 * 1024 * 1024 + 1,
      modifiedAt: "2026-11-10T08:00:00.000Z",
      content: null,
      fingerprint: null,
      tooLarge: true,
    });
  });

  it("reads a document of 5 MiB exactly", async () => {
    bed.disk.writeFile({
      path: `${FOLDER}/big.md`,
      content: "#".repeat(5 * 1024 * 1024),
    });

    await expect(read("big.md")).resolves.toMatchObject({ tooLarge: false });
  });

  it("gives no content for an image, nor for a document whose bytes are not UTF-8 past its head", async () => {
    bed.disk.writeBytes({
      path: `${FOLDER}/logo.png`,
      bytes: new Uint8Array([0x89, 0x50]),
    });
    const late = new Uint8Array(9 * 1024).fill(0x61);
    late[9 * 1024 - 1] = 0xff;
    bed.disk.writeBytes({ path: `${FOLDER}/late.md`, bytes: late });

    await expect(read("logo.png")).resolves.toMatchObject({
      kind: "other",
      content: null,
      fingerprint: null,
      tooLarge: false,
    });
    await expect(read("late.md")).resolves.toMatchObject({
      kind: "other",
      size: 9 * 1024,
      content: null,
      fingerprint: null,
    });
  });

  it("reads nothing for a name that is not in the task folder, or that leaves it", async () => {
    await expect(read("gone.md")).resolves.toBeNull();
    await expect(read("../../../../src/app.ts")).resolves.toBeNull();
  });
});
