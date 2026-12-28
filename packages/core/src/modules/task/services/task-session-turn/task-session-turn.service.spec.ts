import { SessionTurnedOnEvent } from "@repo/core/modules/session/domain/session/session-turned-on.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  bootScripts,
  type ScriptBed,
  scriptTaskId,
  settledScript,
} from "@repo/core/test-utils/script-testing";
import {
  bootTaskCreation,
  firstSessionIdOf,
  firstSessionOf,
  pickUpATask,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ID = "0190a3c2-7b1e-7c00-8000-000000000001";

describe("TaskSessionTurnService", () => {
  let bed: TaskCreationBed;

  beforeEach(async () => {
    bed = await bootTaskCreation();
    const repo = await bed.addRepo({ root: "/code/platform" });
    await bed.commands.execute(
      new CreateTaskCommand({
        labels: [],
        withoutTools: [],
        askToolsOf: [],
        stepsAgent: null,
        startRef: null,
        inputs: null,
        from: "base",
        orgId: null,
        id: ID,
        prompt: "Fix the login",
        repoId: repo.id,
        session: firstSessionOf(ID),
      }),
    );
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function sessionStates(): Promise<string[] | undefined> {
    const sessions = await bed.module.get(SessionService).forTasks([ID]);
    return sessions.get(ID)?.map((session) => session.state);
  }

  it("turns off again a session of an archived task that turns on, and the task stays archived", async () => {
    const tasks = bed.module.get(TaskService);
    await tasks.archive(ID, { documents: null });
    await expect(sessionStates()).resolves.toEqual(["off"]);

    await bed.module.get(SessionService).turn(firstSessionIdOf(ID), "on");
    bed.events.publish(new SessionTurnedOnEvent(ID));

    await vi.waitFor(async () => {
      await expect(sessionStates()).resolves.toEqual(["off"]);
    });
    await expect(tasks.isArchived(ID)).resolves.toBe(true);
    await expect(tasks.stateOf(ID)).resolves.toBe("off");
  });

  describe("in a picked-up task", () => {
    const PICKED = scriptTaskId(9);
    const LAUNCH = "#!/bin/sh\npnpm dev &\n";
    let scripts: ScriptBed;

    beforeEach(async () => {
      scripts = await bootScripts();
      const repo = await scripts.addRepo({ root: "/code/picked" });
      const picked = await pickUpATask(scripts, {
        taskId: PICKED,
        repoId: repo.id,
      });
      await launchSettled(["absent"]);
      scripts.scripts.write(
        scripts.launchOf(picked.worktree.path ?? ""),
        LAUNCH,
      );
      await scripts.module.get(SessionService).create({
        ...firstSessionOf(PICKED),
        taskId: PICKED,
        prompt: "Read their plan",
      });
    });

    afterEach(async () => {
      await scripts.module.close();
    });

    function launchSettled(
      statuses: string[],
    ): ReturnType<typeof settledScript> {
      return settledScript(scripts.module, {
        taskId: PICKED,
        script: "launch",
        statuses,
      });
    }

    async function turnedOnAgain(): Promise<void> {
      await scripts.module
        .get(SessionService)
        .turn(firstSessionIdOf(PICKED), "on")
        .catch(() => undefined);
      scripts.events.publish(new SessionTurnedOnEvent(PICKED));
    }

    async function pickedSessionStates(): Promise<string[] | undefined> {
      const sessions = await scripts.module
        .get(SessionService)
        .forTasks([PICKED]);
      return sessions.get(PICKED)?.map((session) => session.state);
    }

    it("turns the task back on and asks launch when one of its sessions turns on", async () => {
      const tasks = scripts.module.get(TaskService);
      await tasks.turnOff(PICKED);

      await turnedOnAgain();

      const asked = await launchSettled(["waiting"]);
      expect(asked.state.question).toMatchObject({ content: LAUNCH });
      await expect(tasks.stateOf(PICKED)).resolves.toBe("on");
    });

    it("turns off again a session of a picked-up task I put down, and asks no launch", async () => {
      const tasks = scripts.module.get(TaskService);
      await tasks.putDown(PICKED);
      const spawned = scripts.processes.spawned.length;

      await turnedOnAgain();

      await vi.waitFor(async () => {
        await expect(pickedSessionStates()).resolves.toEqual(["off"]);
      });
      await expect(tasks.stateOf(PICKED)).resolves.toBe("off");
      expect(scripts.processes.spawned).toHaveLength(spawned);
    });
  });
});
