import { FlowService } from "@repo/core/modules/flow/flow.service";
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

  it("tells the tools when a task began, and nothing for one it does not know", async () => {
    const told = vi.spyOn(
      bed.module.get(ToolService, { strict: false }),
      "tellTasksWith",
    );
    bed.module.get(TaskToolService).onModuleInit();
    const tasks = told.mock.calls[0]?.[0];
    const [task] = await bed.module.get(TaskService).summaries();

    expect(task?.createdAt).toBeInstanceOf(Date);
    expect(await tasks?.startedAt(TASK)).toEqual(task?.createdAt);
    expect(
      await tasks?.startedAt("0190a3c2-7b1e-7c00-8000-0000000000ff"),
    ).toBeNull();
  });

  it("tells the tools which tool a conversation is about, and none for a task", async () => {
    const told = vi.spyOn(
      bed.module.get(ToolService, { strict: false }),
      "tellConversationsWith",
    );
    bed.module.get(TaskToolService).onModuleInit();
    const toolOf = told.mock.calls[0]?.[0];
    const before = await toolOf?.(TASK);

    await bed.module
      .get(FlowService, { strict: false })
      .toolConversationStarted({
        tool: {
          repoId: null,
          name: "clients/search",
          level: "personal",
          purpose: "change",
          shown: "~/.verdikt/tools/clients/search.py",
        },
        request: "Search by email too",
        taskId: TASK,
        sessionId: TASK,
      });

    expect(before).toBeNull();
    await expect(toolOf?.(TASK)).resolves.toEqual({
      repoId: null,
      name: "clients/search",
    });
  });
});
