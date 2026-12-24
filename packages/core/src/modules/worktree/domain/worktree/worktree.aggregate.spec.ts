import { WorktreeAggregate } from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import { describe, expect, it } from "vitest";

const STARTED = new Date("2026-11-14T10:00:00.000Z");
const DONE = new Date("2026-11-14T10:00:03.000Z");

function started(): WorktreeAggregate {
  return WorktreeAggregate.start({
    taskId: "0190a3c2-7b1e-7c00-8000-000000000001",
    repoId: "0190a3c2-7b1e-7c00-8000-0000000000aa",
    path: "/home/me/Verdikt/worktrees/platform/fix",
    branch: "ada/fix",
    at: STARTED,
  });
}

describe("WorktreeAggregate", () => {
  it("starts while it is being made, known by its task", () => {
    const worktree = started();

    expect(worktree.taskId).toBe("0190a3c2-7b1e-7c00-8000-000000000001");
    expect(worktree.isCreating()).toBe(true);
    expect(worktree.failure).toBeNull();
  });

  it("becomes ready once", () => {
    const worktree = started();

    worktree.ready(DONE);
    worktree.fail("unknown", new Date("2026-11-14T11:00:00.000Z"));

    expect(worktree.status).toBe("ready");
    expect(worktree.failure).toBeNull();
    expect(worktree.updatedAt).toEqual(DONE);
  });

  it("fails with its code, and stays failed", () => {
    const worktree = started();

    worktree.fail("base-missing", DONE);
    worktree.ready(new Date("2026-11-14T11:00:00.000Z"));

    expect(worktree.status).toBe("failed");
    expect(worktree.failure).toBe("base-missing");
    expect(worktree.updatedAt).toEqual(DONE);
  });

  it("remembers the branch its HEAD was on, or the commit when it was on none", () => {
    const worktree = started();

    expect(worktree.leavesOn({ branch: "ada/fix", head: "c1" }, DONE)).toBe(
      false,
    );
    expect(worktree.updatedAt).toEqual(STARTED);
    expect(worktree.leavesOn({ branch: null, head: "c2" }, DONE)).toBe(true);
    expect(worktree.branch).toBe("ada/fix");
    expect(worktree.detachedCommit).toBe("c2");
    expect(worktree.leavesOn({ branch: "other", head: "c3" }, DONE)).toBe(true);
    expect(worktree.branch).toBe("other");
    expect(worktree.detachedCommit).toBeNull();
    expect(worktree.updatedAt).toEqual(DONE);
  });

  it("keeps its branch when its HEAD is on a branch without a commit", () => {
    const worktree = started();

    expect(worktree.leavesOn({ branch: "empty", head: null }, DONE)).toBe(
      false,
    );
    expect(worktree.branch).toBe("ada/fix");
  });

  it("forgets the commit once it is back", () => {
    const worktree = started();
    worktree.leavesOn({ branch: null, head: "c2" }, DONE);

    worktree.comesBack(DONE);

    expect(worktree.detachedCommit).toBeNull();
    expect(worktree.branch).toBe("ada/fix");
  });
});
