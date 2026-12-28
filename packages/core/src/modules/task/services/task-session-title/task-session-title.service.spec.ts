import type { PrintAnswer } from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.port";
import { SessionTitledEvent } from "@repo/core/modules/session/domain/session/session-titled.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { RenameTaskCommand } from "@repo/core/modules/task/commands/rename-task/rename-task.command";
import { TurnTaskCommand } from "@repo/core/modules/task/commands/turn-task/turn-task.command";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import {
  bootTaskCreation,
  firstSessionIdOf,
  firstSessionOf,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const PROMPT = "Fix the login page, which crashes on Safari\nSee the logs";
const FIRST_LINE = "Fix the login page, which crashes on Safari";

async function createTask(
  bed: TaskCreationBed,
  prompt = PROMPT,
): Promise<void> {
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
      prompt,
      repoId: repo.id,
      session: firstSessionOf(ID),
    }),
  );
}

describe("TaskSessionTitleService", () => {
  let bed: TaskCreationBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function titleOf(taskId: string): Promise<string | undefined> {
    const { tasks } = await bed.queries.execute(new ListTasksQuery());
    return tasks.find((task) => task.id === taskId)?.title;
  }

  describe("over the task table", () => {
    beforeEach(async () => {
      bed = await bootTaskCreation();
    });

    it("gives the task the short title of the session born of its prompt, with the session", async () => {
      const answer = Promise.withResolvers<PrintAnswer>();
      bed.claudeCode.answerPrints(answer.promise);
      await createTask(bed);

      answer.resolve({ kind: "answered", text: "Login crash on Safari" });

      await vi.waitFor(async () => {
        await expect(titleOf(ID)).resolves.toBe("Login crash on Safari");
      });
      const { tasks } = await bed.queries.execute(new ListTasksQuery());
      expect(tasks[0]?.sessions.map((session) => session.title)).toEqual([
        "Login crash on Safari",
      ]);
    });

    it("gives the short title to a task whose first line was too long for a title", async () => {
      const answer = Promise.withResolvers<PrintAnswer>();
      bed.claudeCode.answerPrints(answer.promise);
      await createTask(bed, "tell the reviewer about every risk, ".repeat(5));

      answer.resolve({ kind: "answered", text: "Risks for the reviewer" });

      await vi.waitFor(async () => {
        await expect(titleOf(ID)).resolves.toBe("Risks for the reviewer");
      });
    });

    it("gives the task the short title of a session renamed before it came, and leaves the session its own title", async () => {
      const answer = Promise.withResolvers<PrintAnswer>();
      bed.claudeCode.answerPrints(answer.promise);
      await createTask(bed);
      await vi.waitFor(() => {
        expect(bed.claudeCode.asked).toHaveLength(1);
      });
      await bed.module
        .get(SessionService)
        .rename(firstSessionIdOf(ID), "Safari login");

      answer.resolve({ kind: "answered", text: "Login crash on Safari" });

      await vi.waitFor(async () => {
        await expect(titleOf(ID)).resolves.toBe("Login crash on Safari");
      });
      const { tasks } = await bed.queries.execute(new ListTasksQuery());
      expect(tasks[0]?.sessions.map((session) => session.title)).toEqual([
        "Safari login",
      ]);
    });

    it("keeps a short title that came while the worktree of the task was being made", async () => {
      const answer = Promise.withResolvers<PrintAnswer>();
      bed.claudeCode.answerPrints(answer.promise);
      const made = Promise.withResolvers<void>();
      const add = bed.git.addWorktree.bind(bed.git);
      bed.git.addWorktree = async (input) => {
        await made.promise;
        return add(input);
      };
      const created = createTask(bed);
      await vi.waitFor(async () => {
        await expect(titleOf(ID)).resolves.toBe(FIRST_LINE);
      });

      answer.resolve({ kind: "answered", text: "Login crash on Safari" });
      await vi.waitFor(async () => {
        await expect(titleOf(ID)).resolves.toBe("Login crash on Safari");
      });
      made.resolve();
      await created;

      await expect(titleOf(ID)).resolves.toBe("Login crash on Safari");
      const { tasks } = await bed.queries.execute(new ListTasksQuery());
      expect(tasks[0]?.branch).not.toBeNull();
    });

    it("keeps the title of a task renamed before the short title came", async () => {
      await createTask(bed);
      await bed.commands.execute(
        new RenameTaskCommand({ taskId: ID, title: "My own name" }),
      );

      bed.events.publish(
        new SessionTitledEvent(
          ID,
          firstSessionIdOf(ID),
          FIRST_LINE,
          "Login crash on Safari",
        ),
      );
      await new Promise((resolve) => setImmediate(resolve));

      await expect(titleOf(ID)).resolves.toBe("My own name");
    });

    describe("while another write of the task is under way", () => {
      let read: PromiseWithResolvers<void>;
      let held: PromiseWithResolvers<void>;

      beforeEach(async () => {
        await createTask(bed);
        const tasks = bed.module.get<symbol, TaskRepositoryPort>(
          TASK_REPOSITORY,
        );
        const getById = tasks.getById.bind(tasks);
        read = Promise.withResolvers<void>();
        held = Promise.withResolvers<void>();
        vi.spyOn(tasks, "getById").mockImplementationOnce(async (id) => {
          const found = await getById(id);
          read.resolve();
          await held.promise;
          return found;
        });
        bed.events.publish(
          new SessionTitledEvent(
            ID,
            firstSessionIdOf(ID),
            FIRST_LINE,
            "Login crash on Safari",
          ),
        );
        await read.promise;
      });

      it("keeps a task turned off while it took its short title", async () => {
        const turned = bed.commands.execute(
          new TurnTaskCommand({ taskId: ID, state: "off" }),
        );
        await new Promise((resolve) => setImmediate(resolve));
        held.resolve();
        await turned;

        await vi.waitFor(async () => {
          await expect(titleOf(ID)).resolves.toBe("Login crash on Safari");
        });
        const { tasks } = await bed.queries.execute(new ListTasksQuery());
        expect(tasks[0]?.state).toBe("off");
      });

      it("keeps the title of a task renamed while it took its short title", async () => {
        const renamed = bed.commands.execute(
          new RenameTaskCommand({ taskId: ID, title: "My own name" }),
        );
        await new Promise((resolve) => setImmediate(resolve));
        held.resolve();
        await renamed;
        await new Promise((resolve) => setImmediate(resolve));

        await expect(titleOf(ID)).resolves.toBe("My own name");
      });
    });

    it("logs, and throws nothing, for a task the table does not have", async () => {
      bed.events.publish(
        new SessionTitledEvent(
          "0190a3c2-7b1e-7c00-8000-0000000000ff",
          firstSessionIdOf(ID),
          FIRST_LINE,
          "Login crash on Safari",
        ),
      );

      await vi.waitFor(() => {
        expect(bed.logger.messages("error")).toContain(
          "the task of a titled session could not take its short title",
        );
      });
    });
  });
});
