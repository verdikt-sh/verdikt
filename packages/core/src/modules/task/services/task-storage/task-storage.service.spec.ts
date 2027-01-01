import { TaskStorageService } from "@repo/core/modules/task/services/task-storage/task-storage.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { archiveTask } from "@repo/core/test-utils/archive-testing";
import {
  bootTaskCreation,
  createTaskInRepo,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const UNKNOWN = "0190a3c2-7b1e-7c00-8000-000000000002";

describe("TaskStorageService", () => {
  let bed: TaskCreationBed;
  let tasks: TaskStorageService;

  beforeEach(async () => {
    bed = await bootTaskCreation();
    tasks = bed.module.get(TaskStorageService);
    await createTaskInRepo(bed, {
      taskId: TASK,
      root: "/code/platform",
      originUrl: "git@example.invalid:acme/platform.git",
    });
    await vi.waitUntil(async () => (await tasks.worktrees()).length === 1);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("tells the facts of the tasks it knows, archived ones included", async () => {
    const known = {
      id: TASK,
      title: "Fix the login",
      repository: "platform",
      organisationId: null,
      isPersonal: true,
    };
    await expect(tasks.tasksOf([TASK, UNKNOWN])).resolves.toEqual([
      { ...known, archivedAt: null },
    ]);

    const at = bed.clock.now();
    await archiveTask(bed.module, { taskId: TASK, at });

    await expect(tasks.tasksOf([TASK])).resolves.toEqual([
      { ...known, archivedAt: at.getTime() },
    ]);
  });

  it("says a task is in use while it is on, and no longer once off", async () => {
    await expect(tasks.inUse([TASK, UNKNOWN])).resolves.toEqual(
      new Set([TASK]),
    );
    await expect(tasks.worktree(TASK)).resolves.toMatchObject({
      isInUse: true,
      organisationId: null,
    });

    await bed.module.get(TaskService).turnOff(TASK);

    await expect(tasks.inUse([TASK, UNKNOWN])).resolves.toEqual(new Set());
    await expect(tasks.worktree(TASK)).resolves.toMatchObject({
      isInUse: false,
      lastUsedAt: bed.clock.now().getTime(),
    });
    await expect(tasks.worktree(UNKNOWN)).resolves.toBeNull();
  });
});
