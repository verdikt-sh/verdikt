import { GetTaskStartQuery } from "@repo/core/modules/repo/queries/get-task-start/get-task-start.query";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";

describe("GetTaskStartQueryHandler", () => {
  let bed: TaskCreationBed;

  beforeEach(async () => {
    bed = await bootTaskCreation();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it.each([
    ["the branch the task started from", "refs/remotes/origin/feat/login"],
    ["the base branch", null],
  ])("gives %s", async (_name, startRef) => {
    await expect(startOf(startRef)).resolves.toEqual({ startRef });
  });

  it("gives the base branch once the branch is gone, as the flows of the task are read", async () => {
    await expect(startOf("refs/remotes/origin/gone")).resolves.toEqual({
      startRef: null,
    });
  });

  async function startOf(startRef: string | null) {
    const repo = await bed.addRepo({
      root: "/code/platform",
      current: "main",
      branches: ["main"],
      remotes: { origin: ["feat/login", "main"] },
    });
    vi.spyOn(bed.module.get(WorktreeService), "startOf").mockResolvedValue({
      repoId: repo.id,
      startRef,
    });
    return bed.queries.execute(
      new GetTaskStartQuery({ repoId: repo.id, taskId: TASK_ID }),
    );
  }
});
