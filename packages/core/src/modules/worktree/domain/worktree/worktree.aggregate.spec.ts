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
    base: null,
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

  it("is recreated from a new commit only once ready and when it has a base, which forgets the fetch", () => {
    const base = {
      ref: "origin/main",
      commit: "a".repeat(40),
      remote: "origin",
      fetch: "failed" as const,
      fetchedAt: STARTED,
    };
    const worktree = WorktreeAggregate.start({
      taskId: "0190a3c2-7b1e-7c00-8000-000000000001",
      repoId: "0190a3c2-7b1e-7c00-8000-0000000000aa",
      path: "/home/me/Verdikt/worktrees/platform/fix",
      branch: "ada/fix",
      base,
      at: STARTED,
    });
    const without = started();
    worktree.recreatedFrom({ ref: "main", commit: "b".repeat(40) }, DONE);
    expect(worktree.base).toEqual(base);

    worktree.ready(DONE);
    without.ready(DONE);
    worktree.recreatedFrom({ ref: "main", commit: "b".repeat(40) }, DONE);
    without.recreatedFrom({ ref: "main", commit: "b".repeat(40) }, DONE);

    expect(worktree.base).toEqual({
      ref: "main",
      commit: "b".repeat(40),
      remote: null,
      fetch: null,
      fetchedAt: null,
    });
    expect(without.base).toBeNull();
  });
});
