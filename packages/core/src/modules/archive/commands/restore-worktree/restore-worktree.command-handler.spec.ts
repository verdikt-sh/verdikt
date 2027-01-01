import type { RestoredTaskResponseDto } from "@repo/core/modules/archive/commands/restore-task/restore-task.response.dto";
import { RestoreWorktreeCommand } from "@repo/core/modules/archive/commands/restore-worktree/restore-worktree.command";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  type ArchiveBed,
  bootArchives,
} from "@repo/core/test-utils/archive-run-testing";
import {
  SCRIPT_TEST_WORKTREES,
  scriptTaskId,
} from "@repo/core/test-utils/script-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const TASK = scriptTaskId(1);
const WORKTREE = `${SCRIPT_TEST_WORKTREES}/fix-the-login`;
const TEARDOWN_MS = 200;

describe("RestoreWorktreeCommandHandler", () => {
  let bed: ArchiveBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function readyTask(): Promise<void> {
    bed = await bootArchives({ teardownMs: TEARDOWN_MS });
    await bed.createTask({ index: 1, title: "Fix the login" });
    const worktrees = bed.module.get(WorktreeService);
    await vi.waitFor(async () => {
      await expect(worktrees.placeOf(TASK)).resolves.not.toBeNull();
    });
  }

  function restore(): Promise<RestoredTaskResponseDto> {
    return bed.commands.execute(
      new RestoreWorktreeCommand({ taskId: TASK, branch: "kept" }),
    );
  }

  it("puts the missing worktree back on its kept branch", async () => {
    await readyTask();
    bed.disk.dropFolder(WORKTREE);
    bed.git.dropFolder(WORKTREE);

    await expect(restore()).resolves.toMatchObject({ task: { id: TASK } });

    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      conflict: null,
      lostDocuments: [],
    });
    await expect(bed.worktreePresence(1)).resolves.toEqual({
      kind: "present",
    });
  });

  it("starts no restore while the worktree's folder is there", async () => {
    await readyTask();

    await expect(restore()).resolves.toMatchObject({ task: { id: TASK } });

    await expect(bed.restoreRuns.findAll()).resolves.toEqual([]);
  });
});
