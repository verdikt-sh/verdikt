import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { PinTaskCommand } from "@repo/core/modules/task/commands/pin-task/pin-task.command";
import { UnpinTaskCommand } from "@repo/core/modules/task/commands/unpin-task/unpin-task.command";
import {
  TASK_DB,
  type TaskDb,
} from "@repo/core/modules/task/database/task.tables";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import {
  bootTaskCreation,
  firstSessionOf,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("UnpinTaskCommandHandler", () => {
  let bed: TaskCreationBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function sections(): Promise<{ pinned: string[]; others: string[] }> {
    const { tasks } = await bed.queries.execute(new ListTasksQuery());
    return {
      pinned: tasks.filter((task) => task.pinned).map((task) => task.id),
      others: tasks.filter((task) => !task.pinned).map((task) => task.id),
    };
  }

  async function rows(): Promise<
    Record<string, { position: number; updatedAt: Date }>
  > {
    const found = await bed.module
      .get<symbol, TaskDb>(TASK_DB)
      .selectFrom("task")
      .select(["id", "position", "updated_at"])
      .execute();
    return Object.fromEntries(
      found.map((row) => [
        row.id,
        { position: row.position, updatedAt: row.updated_at },
      ]),
    );
  }

  describe("over the task table", () => {
    const IDS = [
      "0190a3c2-7b1e-7c00-8000-000000000001",
      "0190a3c2-7b1e-7c00-8000-000000000002",
      "0190a3c2-7b1e-7c00-8000-000000000003",
    ] as const;
    const [FIRST, SECOND, THIRD] = IDS;

    beforeEach(async () => {
      bed = await bootTaskCreation();
      const repo = await bed.addRepo({ root: "/code/platform" });
      for (const id of IDS) {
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
            id,
            prompt: id,
            repoId: repo.id,
            session: firstSessionOf(id),
          }),
        );
      }
    });

    it("gives a pinned task back to the other tasks, at the place it had", async () => {
      await bed.commands.execute(new PinTaskCommand({ taskId: SECOND }));
      const before = await rows();
      bed.clock.advance(1000);

      await bed.commands.execute(new UnpinTaskCommand({ taskId: SECOND }));

      await expect(sections()).resolves.toEqual({
        pinned: [],
        others: [THIRD, SECOND, FIRST],
      });
      const after = await rows();
      expect(after[SECOND]?.position).toBe(before[SECOND]?.position);
      expect(after[SECOND]?.updatedAt).toEqual(bed.clock.now());
    });

    it("writes nothing for a task that is not pinned", async () => {
      const before = await rows();
      bed.clock.advance(1000);

      await bed.commands.execute(new UnpinTaskCommand({ taskId: SECOND }));

      await expect(rows()).resolves.toEqual(before);
    });

    it("refuses a task the table does not have", async () => {
      await expect(
        bed.commands.execute(
          new UnpinTaskCommand({
            taskId: "0190a3c2-7b1e-7c00-8000-0000000000ff",
          }),
        ),
      ).rejects.toBeInstanceOf(ArgumentInvalidException);
    });
  });
});
