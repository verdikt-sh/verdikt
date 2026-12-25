import {
  SCRIPT_RUN_REPOSITORY,
  type ScriptRunRepositoryPort,
} from "@repo/core/modules/script/database/script-run/script-run.repository.port";
import { ScriptRunAggregate } from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import {
  type TaskRunningChanges,
  ScriptRunningService,
} from "@repo/core/modules/script/services/script-running/script-running.service";
import { ScriptViewService } from "@repo/core/modules/script/services/script-view/script-view.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { queriesOn } from "@repo/core/test-utils/query-count";
import {
  SCRIPT_TEST_WORKTREES,
  scriptTaskId,
} from "@repo/core/test-utils/script-testing";
import { pickUpATask } from "@repo/core/test-utils/task-creation-testing";
import {
  bootTaskTerminals,
  type TaskTerminalBed,
} from "@repo/core/test-utils/terminal-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LAUNCH = "#!/bin/sh\npnpm install\n";
const FIRST_PID = 5000;
const WORKTREE = `${SCRIPT_TEST_WORKTREES}/fix-the-login`;
const TASK = scriptTaskId(1);

describe("ScriptRunningService", () => {
  let bed: TaskTerminalBed;

  beforeEach(async () => {
    bed = await bootTaskTerminals();
  });

  afterEach(async () => {
    await bed.terminals.closeAll();
    await bed.module.close();
  });

  function running(): ScriptRunningService {
    return bed.module.get(ScriptRunningService);
  }

  async function launchStatus(statuses: string[]): Promise<void> {
    await vi.waitFor(async () => {
      const view = await bed.module.get(ScriptViewService).view(TASK, "launch");
      expect(statuses).toContain(view.state.status);
    });
  }

  async function approvedLaunch(): Promise<void> {
    bed.scripts.write(bed.launchOf(WORKTREE), LAUNCH);
    await bed.createTask({ index: 1, title: "Fix the login" });
    await launchStatus(["waiting"]);
    const asked = await bed.module.get(ScriptViewService).view(TASK, "launch");
    await bed.service.approve({
      taskId: TASK,
      script: "launch",
      fingerprint: asked.state.question?.fingerprint ?? "",
    });
  }

  it("reads a task whose repo has no launch as ready once it ran in this run of the app", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await launchStatus(["absent"]);

    await expect(running().runningOf(TASK)).resolves.toBe("ready");
  });

  it("reads a task as running while its launch runs and while what it left runs", async () => {
    await approvedLaunch();
    expect(await running().runningOf(TASK)).toBe("running");
    bed.processes.addRow({ pid: 7000, ppid: FIRST_PID, pgid: FIRST_PID });
    bed.processes.exit(FIRST_PID, { code: 0, signal: null, error: null });
    await launchStatus(["passed"]);

    expect(await running().runningOf(TASK)).toBe("running");
  });

  it("reads a task as stopped when its launch passed before this run of the app and nothing runs", async () => {
    const run = ScriptRunAggregate.open({
      taskId: TASK,
      script: "launch",
      at: new Date(0),
    });
    run.miss(new Date(0));
    await bed.module
      .get<ScriptRunRepositoryPort>(SCRIPT_RUN_REPOSITORY)
      .save(run);

    await expect(running().runningOf(TASK)).resolves.toBe("stopped");
  });

  it("runs launch again when a task that is on but stopped is turned on", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await launchStatus(["absent"]);
    const old = ScriptRunAggregate.open({
      taskId: TASK,
      script: "launch",
      at: new Date(0),
    });
    old.miss(new Date(0));
    await bed.module
      .get<ScriptRunRepositoryPort>(SCRIPT_RUN_REPOSITORY)
      .save(old);
    expect(await running().runningOf(TASK)).toBe("stopped");

    await bed.turnTask({ index: 1, state: "on" });

    await vi.waitFor(async () => {
      expect(await running().runningOf(TASK)).toBe("ready");
    });
  });

  it("pushes the reading of every task that is on, then only what changes", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await launchStatus(["absent"]);
    const stop = new AbortController();
    const seen: TaskRunningChanges[] = [];
    const feed = running().changes({ signal: stop.signal });

    const first = await feed.next();
    seen.push(first.done === true ? { changes: [] } : first.value);
    stop.abort();

    expect(seen).toEqual([{ changes: [{ taskId: TASK, running: "ready" }] }]);
  });

  it("asks the runs once for all the tasks that are on", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await launchStatus(["absent"]);
    const repo = await bed.addRepo({ root: "/code/website", userName: "Ada" });
    for (const index of [2, 3, 4, 5, 6]) {
      await pickUpATask(bed, { taskId: scriptTaskId(index), repoId: repo.id });
    }
    const runs = bed.module.get<ScriptRunRepositoryPort>(SCRIPT_RUN_REPOSITORY);
    await vi.waitFor(async () => {
      const statuses = (await runs.findAll()).map(({ status }) => status);
      expect(statuses).toEqual(Array.from({ length: 6 }, () => "absent"));
    });
    const stop = new AbortController();
    const feed = running().changes({ signal: stop.signal });

    let tasks: string[] = [];
    const queries = await queriesOn("script_run", async () => {
      const first = await feed.next();
      tasks =
        first.done === true
          ? []
          : first.value.changes.map(({ taskId }) => taskId);
    });
    stop.abort();

    expect(tasks).toEqual([1, 2, 3, 4, 5, 6].map(scriptTaskId));
    expect(queries).toHaveLength(1);
  });

  it("pushes the tasks I picked up that are on, and none that is off, put down or ended, nor a task of mine archived", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await launchStatus(["absent"]);
    const repo = await bed.addRepo({ root: "/code/website", userName: "Ada" });
    for (const index of [2, 3, 4, 5]) {
      await pickUpATask(bed, { taskId: scriptTaskId(index), repoId: repo.id });
    }
    const tasks = bed.module.get(TaskService);
    await tasks.archive(TASK, { documents: null });
    await tasks.turnOff(scriptTaskId(3));
    await tasks.putDown(scriptTaskId(4));
    await tasks.followMemberTask(scriptTaskId(5), "gone");
    const stop = new AbortController();
    const feed = running().changes({ signal: stop.signal });

    const first = await feed.next();
    stop.abort();

    expect(first.done === true ? [] : first.value.changes).toEqual([
      { taskId: scriptTaskId(2), running: expect.any(String) },
    ]);
  });
});
