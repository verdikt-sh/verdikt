import { SessionTurnedOnEvent } from "@repo/core/modules/session/domain/session/session-turned-on.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  bootTaskCreation,
  firstSessionIdOf,
  firstSessionOf,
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
});
