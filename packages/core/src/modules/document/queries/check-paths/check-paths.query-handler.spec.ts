import { FileKindDomainService } from "@repo/core/modules/document/domain/services/file-kind/file-kind.domain-service";
import { CheckPathsQuery } from "@repo/core/modules/document/queries/check-paths/check-paths.query";
import { CheckPathsQueryHandler } from "@repo/core/modules/document/queries/check-paths/check-paths.query-handler";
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

describe("CheckPathsQueryHandler", () => {
  let bed: TaskCreationBed;
  let handler: CheckPathsQueryHandler;

  function check(taskId: string, paths: string[]) {
    return handler.execute(new CheckPathsQuery({ taskId, paths }));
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
    handler = new CheckPathsQueryHandler(
      new FileContentService(worktrees, new FileKindDomainService()),
    );
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("says, in the order asked, which paths are files of the worktree and of which kind", async () => {
    bed.disk.writeFile({ path: `${WORKTREE}/src/app.ts`, content: "a" });
    bed.disk.writeFile({ path: `${WORKTREE}/docs/plan.md`, content: "# P" });
    bed.disk.writeBytes({
      path: `${WORKTREE}/logo.png`,
      bytes: new Uint8Array([0x89, 0x00]),
    });

    await expect(
      check(TASK_ID, [
        "docs/plan.md",
        "../outside.ts",
        "src/app.ts",
        "src/gone.ts",
        "logo.png",
        "./src/app.ts",
      ]),
    ).resolves.toEqual({
      paths: [
        { path: "docs/plan.md", kind: "markdown" },
        { path: "../outside.ts", kind: null },
        { path: "src/app.ts", kind: "text" },
        { path: "src/gone.ts", kind: null },
        { path: "logo.png", kind: "other" },
        { path: "./src/app.ts", kind: "text" },
      ],
    });
  });

  it("finds no path of a task it does not know", async () => {
    await expect(
      check("0190a3c2-7b1e-7c00-8000-000000000009", ["src/app.ts"]),
    ).resolves.toEqual({ paths: [{ path: "src/app.ts", kind: null }] });
  });
});
