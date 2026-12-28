import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { RenameTaskCommand } from "@repo/core/modules/task/commands/rename-task/rename-task.command";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import {
  bootTaskCreation,
  firstSessionOf,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("RenameTaskCommandHandler", () => {
  let bed: TaskCreationBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function titleOf(taskId: string): Promise<string | undefined> {
    const { tasks } = await bed.queries.execute(new ListTasksQuery());
    return tasks.find((task) => task.id === taskId)?.title;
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

    it("keeps the new title by the rule of a task's title", async () => {
      await bed.commands.execute(
        new RenameTaskCommand({
          taskId: ID,
          title: `Fix the login on Safari${"!".repeat(130)}`,
        }),
      );

      await expect(titleOf(ID)).resolves.toBe(
        `Fix the login on Safari${"!".repeat(96)}…`,
      );
    });

    it("refuses a task the table does not have", async () => {
      await expect(
        bed.commands.execute(
          new RenameTaskCommand({
            taskId: "0190a3c2-7b1e-7c00-8000-0000000000ff",
            title: "Fix",
          }),
        ),
      ).rejects.toBeInstanceOf(ArgumentInvalidException);
      await expect(titleOf(ID)).resolves.toBe("Fix the login");
    });
  });
});
