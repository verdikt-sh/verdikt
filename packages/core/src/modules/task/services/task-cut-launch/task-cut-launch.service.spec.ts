import { FlowService } from "@repo/core/modules/flow/flow.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { AddSessionCommand } from "@repo/core/modules/task/commands/add-session/add-session.command";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import { TaskCutLaunchService } from "@repo/core/modules/task/services/task-cut-launch/task-cut-launch.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import {
  firstSessionOf,
  pickUpATask,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const PICKED_UP = "0190a3c2-7b1e-7c00-8000-000000000002";
const ADDED = "0190a3c2-7b1e-7c00-8000-0000000000a2";

describe("TaskCutLaunchService", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "research", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: "steps:\n  - skill: research\n" },
      { name: "tidy", text: "task: false\nsteps:\n  - skill: research\n" },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function launched(prompt: string): Promise<unknown> {
    return createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt,
      session: firstSessionOf(TASK_ID),
    });
  }

  async function cutBeforeTheTaskIsKept(prompt: string): Promise<void> {
    const tasks = bed.module.get<symbol, TaskRepositoryPort>(TASK_REPOSITORY);
    const save = vi
      .spyOn(tasks, "save")
      .mockRejectedValue(new Error("the app stopped here"));
    await expect(launched(prompt)).rejects.toThrow("the app stopped here");
    save.mockRestore();
  }

  function added(taskId: string, prompt: string): Promise<unknown> {
    return bed.commands.execute(
      new AddSessionCommand({
        withoutTools: [],
        askToolsOf: [],
        stepsAgent: null,
        ...firstSessionOf(taskId),
        id: ADDED,
        taskId,
        prompt,
        inputs: null,
        from: "base",
      }),
    );
  }

  async function reopened(): Promise<void> {
    await bed.module.get(TaskCutLaunchService).onModuleInit();
    await bed.module.get(FlowService).onApplicationBootstrap();
  }

  async function left(taskId = TASK_ID): Promise<unknown> {
    const runs = await bed.module.get(FlowService).taskRuns([taskId]);
    const sessions = await bed.module.get(SessionService).countsFor([taskId]);
    return { runs: runs.length, sessions: sessions.get(taskId) ?? 0 };
  }

  it("leaves no run and no session of a flow cut before its task was kept", async () => {
    await cutBeforeTheTaskIsKept("/ship the login");
    await expect(left()).resolves.toEqual({ runs: 1, sessions: 1 });

    await reopened();

    await expect(left()).resolves.toEqual({ runs: 0, sessions: 0 });
  });

  it("leaves no run and no session of a flow that runs in the checkout, cut before its task was kept", async () => {
    await cutBeforeTheTaskIsKept("/tidy the readme");
    await expect(left()).resolves.toEqual({ runs: 1, sessions: 1 });

    await reopened();

    await expect(left()).resolves.toEqual({ runs: 0, sessions: 0 });
  });

  it("leaves no session of a prompt cut before its task was kept", async () => {
    await cutBeforeTheTaskIsKept("fix the login");

    await reopened();

    await expect(left()).resolves.toEqual({ runs: 0, sessions: 0 });
  });

  it("keeps the runs and sessions of a task that is there", async () => {
    await launched("/ship the login");

    await reopened();

    await expect(left()).resolves.toEqual({ runs: 1, sessions: 1 });
  });

  it("keeps the runs and sessions of an archived task", async () => {
    await launched("/ship the login");
    await bed.module.get(TaskService).archive(TASK_ID, { documents: null });

    await reopened();

    await expect(left()).resolves.toEqual({ runs: 1, sessions: 1 });
  });

  it("keeps the sessions of a picked up task", async () => {
    const { id: repoId } = await bed.addRepo({
      root: "/code/theirs",
      userName: "Ada",
    });
    await pickUpATask(bed, { taskId: PICKED_UP, repoId });
    await added(PICKED_UP, "fix the login");

    await reopened();

    await expect(left(PICKED_UP)).resolves.toEqual({ runs: 0, sessions: 1 });
  });

  it("lets the user retry the worktree of a task cut before it was begun", async () => {
    await launched("/ship the login");
    const worktree = await bed.worktreeRows.getById(TASK_ID);
    if (worktree === null) {
      throw new Error("the task has no worktree");
    }
    await bed.worktreeRows.delete(worktree);

    await reopened();

    const { tasks } = await bed.queries.execute(new ListTasksQuery());
    expect(tasks.find(({ id }) => id === TASK_ID)?.worktree).toMatchObject({
      status: "failed",
      failure: "interrupted",
    });
  });
});
