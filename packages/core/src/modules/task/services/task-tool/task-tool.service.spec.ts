import { TaskToolService } from "@repo/core/modules/task/services/task-tool/task-tool.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import {
  bootTaskCreation,
  createTaskInRepo,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-0000000000bb";

describe("TaskToolService", () => {
  let bed: TaskCreationBed;

  beforeEach(async () => {
    bed = await bootTaskCreation();
    await createTaskInRepo(bed, {
      taskId: TASK,
      root: "/code/widget",
      originUrl: "git@github.com:acme/widget.git",
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it.each([
    {
      what: "turned off",
      leave: (tasks: TaskService) => tasks.turnOff(TASK),
      isArchived: false,
    },
    {
      what: "archived",
      leave: (tasks: TaskService) => tasks.archive(TASK, { documents: null }),
      isArchived: true,
    },
  ])(
    "tells the tools that a task is on, until it is $what",
    async ({ leave, isArchived }) => {
      const told = vi.spyOn(
        bed.module.get(ToolService, { strict: false }),
        "tellTasksWith",
      );
      bed.module.get(TaskToolService).onModuleInit();
      const tasks = told.mock.calls[0]?.[0];
      const now = () =>
        Promise.all([tasks?.isOn(TASK), tasks?.isArchived(TASK)]);
      const before = await now();

      await leave(bed.module.get(TaskService));

      expect(before).toEqual([true, false]);
      expect(await now()).toEqual([false, isArchived]);
    },
  );
});
