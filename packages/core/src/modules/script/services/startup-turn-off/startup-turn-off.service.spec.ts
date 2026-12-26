import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ofType } from "@nestjs/cqrs";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import {
  SCRIPT_RUN_REPOSITORY,
  type ScriptRunRepositoryPort,
} from "@repo/core/modules/script/database/script-run/script-run.repository.port";
import { ScriptRunAggregate } from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import { TEARDOWN_TIMINGS } from "@repo/core/modules/script/services/teardown-wait/teardown-wait.config";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  bootScripts,
  fileDatabase,
  reopenScripts,
  type ScriptBed,
  SCRIPT_TEST_WORKTREES,
  scriptTaskId,
  settledScript,
} from "@repo/core/test-utils/script-testing";
import {
  pickUpATask,
  refusePickedUpTurnOff,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const FIRST_PID = 5000;
const TASK = scriptTaskId(1);
const OTHER = scriptTaskId(2);
const WORKTREE = `${SCRIPT_TEST_WORKTREES}/fix-the-login`;
const TEARDOWN = "#!/bin/sh\ndocker compose down\n";
const EXITED = { code: 0, signal: null, error: null };
const FAILED = { code: 3, signal: null, error: null };
const LONG_MS = 60_000;
const SHORT_MS = 20;
const FAILURE = "the teardown of a task left on failed when Verdikt started";
const OVER_BOUND =
  "the teardown of a task left on was stopped at its bound when Verdikt started";

describe("StartupTurnOffService", () => {
  let top: string;
  let first: ScriptBed;
  let bed: TaskCreationBed;

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-startup-")));
    first = await bootScripts({ dialect: database() });
    bed = first;
    await createReady({ index: 1, title: "Fix the login" });
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(top, { recursive: true, force: true });
  });

  function database() {
    return fileDatabase(join(top, "app.db"));
  }

  async function createReady(input: {
    index: number;
    title: string;
  }): Promise<void> {
    await first.createTask(input);
    await settledScript(first.module, {
      taskId: scriptTaskId(input.index),
      script: "launch",
      statuses: ["absent"],
    });
  }

  function teardownIs(statuses: string[]): Promise<unknown> {
    return settledScript(bed.module, {
      taskId: TASK,
      script: "teardown",
      statuses,
    });
  }

  async function trustTeardown(): Promise<void> {
    first.scripts.write(`${WORKTREE}/.verdikt/teardown.sh`, TEARDOWN);
    await first.turnTask({ index: 1, state: "off" });
    await teardownIs(["waiting"]);
    const asked = await first.views.view(TASK, "teardown");
    await first.service.approve({
      taskId: TASK,
      script: "teardown",
      fingerprint: asked.state.question?.fingerprint ?? "",
    });
    endLastScript(EXITED);
    await teardownIs(["passed"]);
    await first.turnTask({ index: 1, state: "on" });
    await settledScript(first.module, {
      taskId: TASK,
      script: "launch",
      statuses: ["absent"],
    });
  }

  function endLastScript(exit: typeof FAILED): void {
    first.processes.exit(FIRST_PID + first.processes.spawned.length - 1, exit);
  }

  async function startAgain(teardownMs = LONG_MS): Promise<void> {
    await first.module.close();
    bed = await reopenScripts(first, {
      dialect: database(),
      overrides: [{ provide: TEARDOWN_TIMINGS, useValue: { teardownMs } }],
    });
  }

  async function openWithoutStarting(): Promise<void> {
    bed = await reopenScripts(first, { dialect: database(), init: false });
  }

  function stateOf(taskId: string): Promise<string> {
    return bed.module.get(TaskService).stateOf(taskId);
  }

  it("turns off every task left on, mine and picked up, before the page can read it", async () => {
    const repo = await first.addRepo({ root: "/code/widget" });
    await pickUpATask(first, { taskId: OTHER, repoId: repo.id });
    await expect(stateOf(TASK)).resolves.toBe("on");
    await expect(stateOf(OTHER)).resolves.toBe("on");

    await startAgain();

    await expect(stateOf(TASK)).resolves.toBe("off");
    await expect(stateOf(OTHER)).resolves.toBe("off");
  });

  it.each([
    ["starts", undefined],
    ["starts again under an open app", "restart"],
  ])(
    "keeps on, and asks to launch again, the task whose run goes on after a kept variant when Verdikt %s, and has that run go on",
    async (_name, hostStart) => {
      await createReady({ index: 2, title: "Add billing" });
      await first.module.close();
      bed = await reopenScripts(first, {
        dialect: database(),
        init: false,
        ...(hostStart === undefined
          ? {}
          : { env: { VERDIKT_HOST_START: hostStart } }),
      });
      const flows = bed.module.get(FlowService);
      vi.spyOn(flows, "tasksOfKeptRuns").mockReturnValue([TASK]);
      const turnsOn = vi.spyOn(bed.module.get(TaskService), "turnOn");
      const goesOn = vi.spyOn(flows, "keptRunsGoOn");

      await bed.module.init();

      await expect(stateOf(TASK)).resolves.toBe("on");
      await expect(stateOf(OTHER)).resolves.toBe(
        hostStart === undefined ? "off" : "on",
      );
      await vi.waitFor(() => {
        expect(goesOn).toHaveBeenCalledOnce();
      });
      expect(turnsOn.mock.calls).toEqual([[TASK]]);
    },
  );

  it("leaves the tasks on when the host starts again under an open app", async () => {
    await first.module.close();

    bed = await reopenScripts(first, {
      dialect: database(),
      env: { VERDIKT_HOST_START: "restart" },
    });

    await expect(stateOf(TASK)).resolves.toBe("on");
  });

  it("runs the teardown of a task left on behind the start, and runs none for a task that was off", async () => {
    await trustTeardown();
    await createReady({ index: 2, title: "Add billing" });
    await first.turnTask({ index: 2, state: "off" });
    await settledScript(first.module, {
      taskId: OTHER,
      script: "teardown",
      statuses: ["absent"],
    });
    first.scripts.write(
      `${SCRIPT_TEST_WORKTREES}/add-billing/.verdikt/teardown.sh`,
      TEARDOWN,
    );
    const before = first.processes.spawned.length;

    await startAgain();

    await teardownIs(["running"]);
    expect(first.processes.spawned).toHaveLength(before + 1);
    endLastScript(EXITED);
    await teardownIs(["passed"]);
    expect(bed.logger.messages("warn")).toEqual([]);
  });

  it("logs a teardown that fails, and the task reads Off all the same", async () => {
    await trustTeardown();
    await startAgain();
    await teardownIs(["running"]);

    endLastScript(FAILED);

    await vi.waitFor(() => {
      expect(bed.logger.entries).toContainEqual(
        expect.objectContaining({
          level: "warn",
          message: FAILURE,
          fields: expect.objectContaining({ taskId: TASK }),
        }),
      );
    });
    await expect(stateOf(TASK)).resolves.toBe("off");
  });

  it("stops and logs a teardown that passes its bound, and the task reads Off all the same", async () => {
    await trustTeardown();

    await startAgain(SHORT_MS);

    await teardownIs(["failed"]);
    await vi.waitFor(() => {
      expect(bed.logger.messages("warn")).toEqual([OVER_BOUND]);
    });
    await expect(stateOf(TASK)).resolves.toBe("off");
  });

  it("turns off a task whose last teardown was cut by a stop, and logs no failure of that earlier run", async () => {
    const runs = first.module.get<symbol, ScriptRunRepositoryPort>(
      SCRIPT_RUN_REPOSITORY,
    );
    const cut = ScriptRunAggregate.open({
      taskId: TASK,
      script: "teardown",
      at: first.clock.now(),
    });
    cut.start({ fingerprint: "f".repeat(64), at: first.clock.now() });
    await runs.save(cut);

    await startAgain();

    await teardownIs(["absent"]);
    expect(bed.logger.messages("warn")).toEqual([]);
    expect(bed.logger.messages("error")).toEqual([]);
  });

  it("logs the task it cannot turn off and turns off the others", async () => {
    await createReady({ index: 2, title: "Add billing" });
    await first.module.close();
    bed = await reopenScripts(first, { dialect: database(), init: false });
    const tasks = bed.module.get(TaskService);
    const turnOff = tasks.turnOffLeftOn.bind(tasks);
    vi.spyOn(tasks, "turnOffLeftOn").mockImplementation((taskIds) =>
      taskIds.includes(TASK)
        ? Promise.reject(new Error("boom"))
        : turnOff(taskIds),
    );

    await bed.module.init();

    await expect(stateOf(OTHER)).resolves.toBe("off");
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        level: "error",
        message: "a task left on could not be turned off when Verdikt started",
        fields: expect.objectContaining({ taskId: TASK }),
      }),
    );
  });

  it("finishes my tasks all the same when the picked-up ones cannot be turned off", async () => {
    const repo = await first.addRepo({ root: "/code/widget" });
    await pickUpATask(first, { taskId: OTHER, repoId: repo.id });
    await first.module.close();
    bed = await reopenScripts(first, { dialect: database(), init: false });
    refusePickedUpTurnOff(bed.module);
    const turnedOff: string[] = [];
    bed.events.pipe(ofType(TaskStateChangedEvent)).subscribe((event) => {
      turnedOff.push(event.taskId);
    });

    await bed.module.init();

    await vi.waitFor(() => {
      expect(turnedOff).toEqual([TASK]);
    });
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        level: "error",
        message: "a task left on could not be turned off when Verdikt started",
        fields: expect.objectContaining({ taskId: OTHER }),
      }),
    );
  });

  describe("with more tasks left on than are finished at once", () => {
    const LAST = scriptTaskId(12);
    let held: PromiseWithResolvers<void>;

    beforeEach(async () => {
      held = Promise.withResolvers();
      for (let index = 2; index <= 12; index += 1) {
        await createReady({ index, title: `Task ${String(index)}` });
      }
      await first.module.close();
      bed = await reopenScripts(first, { dialect: database(), init: false });
    });

    function turnsSeen(): string[] {
      const seen: string[] = [];
      bed.events.pipe(ofType(TaskStateChangedEvent)).subscribe((event) => {
        if (event.taskId === LAST) {
          seen.push(event.state);
        }
      });
      return seen;
    }

    function holdFirst(): void {
      const tasks = bed.module.get(TaskService);
      const finish = tasks.finishTurnOff.bind(tasks);
      vi.spyOn(tasks, "finishTurnOff").mockImplementation(async (taskId) => {
        if (taskId === TASK) {
          await held.promise;
        }
        await finish(taskId);
      });
    }

    it("reads every one off once the host is up, and finishes the others behind it", async () => {
      const seen = turnsSeen();
      holdFirst();

      await bed.module.init();

      await expect(bed.module.get(TaskService).turnedOnIds()).resolves.toEqual(
        [],
      );
      expect(seen).toEqual([]);

      held.resolve();
      await vi.waitFor(() => {
        expect(seen).toEqual(["off"]);
      });
    });

    it("finishes a task first when the user turns it on before its turn, and leaves it on", async () => {
      const seen = turnsSeen();
      holdFirst();
      await bed.module.init();

      await bed.module.get(TaskService).turnOn(LAST);

      expect(seen).toEqual(["off", "on"]);
      held.resolve();
      await settledScript(bed.module, {
        taskId: scriptTaskId(11),
        script: "teardown",
        statuses: ["absent"],
      });
      await expect(stateOf(LAST)).resolves.toBe("on");
      expect(seen).toEqual(["off", "on"]);
    });
  });

  describe("when Verdikt quits before every task left on is finished", () => {
    const LEFT_ON = 30;
    const stillWaiting = Array.from({ length: LEFT_ON - 10 }, (_, index) =>
      scriptTaskId(index + 1),
    );
    let quit: PromiseWithResolvers<void>;
    let before: number;

    beforeEach(async () => {
      quit = Promise.withResolvers();
      await trustTeardown();
      for (let index = 2; index <= LEFT_ON; index += 1) {
        await createReady({ index, title: `Task ${String(index)}` });
        first.scripts.write(
          `${SCRIPT_TEST_WORKTREES}/task-${String(index)}/.verdikt/teardown.sh`,
          TEARDOWN,
        );
      }
      await first.module.close();
      before = first.processes.spawned.length;
      await openWithoutStarting();
    });

    function teardownsRun(): string[] {
      return first.processes.spawned.slice(before).map(({ cwd }) => cwd);
    }

    async function quitVerdikt(): Promise<void> {
      await bed.module.close();
      quit.resolve();
    }

    async function finishOnlyTheFirstTen(): Promise<void> {
      const tasks = bed.module.get(TaskService);
      const finish = tasks.finishTurnOff.bind(tasks);
      let asked = 0;
      vi.spyOn(tasks, "finishTurnOff").mockImplementation(async (taskId) => {
        asked += 1;
        if (asked > 10) {
          await quit.promise;
        }
        await finish(taskId);
      });
      await bed.module.init();
      await vi.waitFor(() => {
        expect(teardownsRun()).toHaveLength(10);
      });
    }

    it("runs the teardown of each at the next start, once per task, and every one reads Off", async () => {
      await finishOnlyTheFirstTen();

      await quitVerdikt();
      bed = await reopenScripts(first, { dialect: database() });

      await vi.waitFor(() => {
        expect(teardownsRun()).toHaveLength(LEFT_ON);
      });
      expect(new Set(teardownsRun()).size).toBe(LEFT_ON);
      await expect(bed.module.get(TaskService).turnedOnIds()).resolves.toEqual(
        [],
      );
    });

    it("keeps the state the user gave a task meanwhile", async () => {
      await finishOnlyTheFirstTen();
      const tasks = bed.module.get(TaskService);
      const [turnedOn = "", turnedOff = "", ...others] = stillWaiting;
      await tasks.turnOn(turnedOn);
      await tasks.turnOff(turnedOff);

      await quitVerdikt();
      await openWithoutStarting();

      const leftOn = await bed.module.get(TaskService).turnedOnIds();
      expect(leftOn.toSorted()).toEqual([turnedOn, ...others].toSorted());
    });
  });

  it("leaves a task turned on again while its teardown runs on, and launches it once that teardown ends", async () => {
    await trustTeardown();
    first.scripts.write(first.launchOf(WORKTREE), "#!/bin/sh\npnpm i\n");
    await startAgain();
    await teardownIs(["running"]);

    await bed.module.get(TaskService).turnOn(TASK);
    endLastScript(EXITED);

    await settledScript(bed.module, {
      taskId: TASK,
      script: "launch",
      statuses: ["waiting"],
    });
    await expect(stateOf(TASK)).resolves.toBe("on");
  });
});
