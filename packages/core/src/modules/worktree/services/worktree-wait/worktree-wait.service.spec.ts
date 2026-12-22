import { WorktreeWaitService } from "@repo/core/modules/worktree/services/worktree-wait/worktree-wait.service";
import { describe, expect, it } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-0000000000aa";
const PLACE = { path: "/worktrees/fix-the-login", repoId: "repo" };

describe("WorktreeWaitService", () => {
  it.each([
    [
      "a place",
      (drop: AbortController) => ({
        failure: () => Promise.resolve(null),
        place: () => {
          drop.abort();
          return Promise.resolve(PLACE);
        },
      }),
    ],
    [
      "a failure",
      (drop: AbortController) => ({
        failure: () => {
          drop.abort();
          return Promise.resolve("unknown" as const);
        },
        place: () => Promise.resolve(PLACE),
      }),
    ],
  ])(
    "gives nothing when its signal aborts while it reads %s",
    async (_read, readsOf) => {
      const drop = new AbortController();

      await expect(
        new WorktreeWaitService().settled(TASK_ID, {
          signal: drop.signal,
          ...readsOf(drop),
        }),
      ).resolves.toBeNull();
    },
  );
});
