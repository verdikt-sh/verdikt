import { ofType } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { SessionTurnedOnEvent } from "@repo/core/modules/session/domain/session/session-turned-on.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { RenameTaskCommand } from "@repo/core/modules/task/commands/rename-task/rename-task.command";
import { TurnTaskCommand } from "@repo/core/modules/task/commands/turn-task/turn-task.command";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import {
  TASK_LIST,
  type TaskListPort,
} from "@repo/core/modules/task/services/task-list/task-list.port";
import {
  bootTaskCreation,
  firstSessionIdOf,
  firstSessionOf,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("TurnTaskCommandHandler", () => {
  let bed: TaskCreationBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function stateOf(taskId: string): Promise<string | undefined> {
    const { tasks } = await bed.queries.execute(new ListTasksQuery());
    return tasks.find((task) => task.id === taskId)?.state;
  }

  describe("over the task table", () => {
    const ID = "0190a3c2-7b1e-7c00-8000-000000000001";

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
          prompt: "Fix the login\nIt fails on Safari.",
          repoId: repo.id,
          session: firstSessionOf(ID),
        }),
      );
    });

    it("lists a new task on, and keeps it off once turned off, through a rename", async () => {
      await expect(stateOf(ID)).resolves.toBe("on");

      await bed.commands.execute(
        new TurnTaskCommand({ taskId: ID, state: "off" }),
      );
      await bed.commands.execute(
        new RenameTaskCommand({ taskId: ID, title: "Fix the login on Safari" }),
      );
      await expect(stateOf(ID)).resolves.toBe("off");

      await bed.commands.execute(
        new TurnTaskCommand({ taskId: ID, state: "on" }),
      );
      await expect(stateOf(ID)).resolves.toBe("on");
    });

    it("announces each change of state once, and nothing when the state does not change", async () => {
      const seen: TaskStateChangedEvent[] = [];
      bed.events.pipe(ofType(TaskStateChangedEvent)).subscribe((event) => {
        seen.push(event);
      });

      await bed.commands.execute(
        new TurnTaskCommand({ taskId: ID, state: "on" }),
      );
      await bed.commands.execute(
        new TurnTaskCommand({ taskId: ID, state: "off" }),
      );
      await bed.commands.execute(
        new TurnTaskCommand({ taskId: ID, state: "off" }),
      );
      await bed.commands.execute(
        new TurnTaskCommand({ taskId: ID, state: "on" }),
      );

      expect(seen).toEqual([
        new TaskStateChangedEvent(ID, "off"),
        new TaskStateChangedEvent(ID, "on"),
      ]);
    });

    it("turns the task's sessions off and reaps them before it announces the task off", async () => {
      const order: string[] = [];
      const processes = bed.module.get(ProcessService);
      const reapOwner = processes.reapOwner.bind(processes);
      vi.spyOn(processes, "reapOwner").mockImplementation(async (owner) => {
        const outcomes = await reapOwner(owner);
        order.push(`reaped ${owner.kind} ${owner.id}`);
        return outcomes;
      });
      bed.events.pipe(ofType(TaskStateChangedEvent)).subscribe((event) => {
        order.push(`announced ${event.state}`);
      });

      await bed.commands.execute(
        new TurnTaskCommand({ taskId: ID, state: "off" }),
      );

      expect(order).toEqual([
        `reaped session ${firstSessionIdOf(ID)}`,
        "announced off",
      ]);
      const { tasks } = await bed.queries.execute(new ListTasksQuery());
      expect(tasks[0]?.sessions.map((session) => session.state)).toEqual([
        "off",
      ]);
    });

    it("still announces the task off when its sessions could not all be turned off, and fails with their error", async () => {
      const seen: TaskStateChangedEvent[] = [];
      bed.events.pipe(ofType(TaskStateChangedEvent)).subscribe((event) => {
        seen.push(event);
      });
      const crash = new Error("disk full");
      vi.spyOn(
        bed.module.get(SessionService),
        "turnOffAll",
      ).mockRejectedValueOnce(crash);

      await expect(
        bed.commands.execute(new TurnTaskCommand({ taskId: ID, state: "off" })),
      ).rejects.toBe(crash);
      await bed.commands.execute(
        new TurnTaskCommand({ taskId: ID, state: "on" }),
      );

      expect(seen).toEqual([
        new TaskStateChangedEvent(ID, "off"),
        new TaskStateChangedEvent(ID, "on"),
      ]);
    });

    it("applies a turn on that comes while a turn off still reaps its sessions after it, in order", async () => {
      const seen: TaskStateChangedEvent[] = [];
      bed.events.pipe(ofType(TaskStateChangedEvent)).subscribe((event) => {
        seen.push(event);
      });
      const processes = bed.module.get(ProcessService);
      const reapOwner = processes.reapOwner.bind(processes);
      const reaping = Promise.withResolvers<void>();
      vi.spyOn(processes, "reapOwner").mockImplementationOnce(async (owner) => {
        await reaping.promise;
        return reapOwner(owner);
      });

      const off = bed.commands.execute(
        new TurnTaskCommand({ taskId: ID, state: "off" }),
      );
      await vi.waitFor(() => {
        expect(processes.reapOwner).toHaveBeenCalled();
      });
      const on = bed.commands.execute(
        new TurnTaskCommand({ taskId: ID, state: "on" }),
      );
      reaping.resolve();
      await Promise.all([off, on]);

      expect(seen).toEqual([
        new TaskStateChangedEvent(ID, "off"),
        new TaskStateChangedEvent(ID, "on"),
      ]);
      await expect(stateOf(ID)).resolves.toBe("on");
    });

    it("turns a task that is off back on when one of its sessions turns on", async () => {
      await bed.commands.execute(
        new TurnTaskCommand({ taskId: ID, state: "off" }),
      );

      await bed.module.get(SessionService).turn(firstSessionIdOf(ID), "on");

      bed.events.publish(new SessionTurnedOnEvent(ID));

      await vi.waitFor(async () => {
        await expect(stateOf(ID)).resolves.toBe("on");
      });
    });

    it("leaves a task that is on as it is when one of its sessions turns on", async () => {
      const seen: TaskStateChangedEvent[] = [];
      bed.events.pipe(ofType(TaskStateChangedEvent)).subscribe((event) => {
        seen.push(event);
      });
      const turn = vi.spyOn(
        bed.module.get<symbol, TaskListPort>(TASK_LIST),
        "turn",
      );

      bed.events.publish(new SessionTurnedOnEvent(ID));

      await vi.waitFor(() => {
        expect(turn).toHaveBeenCalledWith({ taskId: ID, state: "on" });
      });
      await turn.mock.results[0]?.value;
      expect(seen).toEqual([]);
    });

    it("logs a session turned on whose task is gone, and turns nothing", async () => {
      const taskId = "0190a3c2-7b1e-7c00-8000-0000000000ff";

      bed.events.publish(new SessionTurnedOnEvent(taskId));

      await vi.waitFor(() => {
        expect(bed.logger.entries).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              message: "the task of a session turned on could not turn on",
            }),
          ]),
        );
      });
    });

    it("refuses a task the table does not have", async () => {
      await expect(
        bed.commands.execute(
          new TurnTaskCommand({
            taskId: "0190a3c2-7b1e-7c00-8000-0000000000ff",
            state: "off",
          }),
        ),
      ).rejects.toBeInstanceOf(ArgumentInvalidException);
      await expect(stateOf(ID)).resolves.toBe("on");
    });
  });
});
