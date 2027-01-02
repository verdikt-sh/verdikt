import { SessionService } from "@repo/core/modules/session/session.service";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { MoveTaskCommand } from "@repo/core/modules/task/commands/move-task/move-task.command";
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
import { afterEach, describe, expect, it } from "vitest";

const ROOT = "/code/platform";

describe("ListTasksQueryHandler", () => {
  let bed: TaskCreationBed;

  afterEach(async () => {
    await bed.module.close();
  });

  describe("over the task table", () => {
    it("lists no task before the first one is created", async () => {
      bed = await bootTaskCreation();

      await expect(bed.queries.execute(new ListTasksQuery())).resolves.toEqual({
        tasks: [],
        flowConversations: [],
        toolConversations: [],
        automationRuns: [],
      });
    });

    it("lists the created tasks, the newest first, each with its repo, its branch and its worktree", async () => {
      bed = await bootTaskCreation();
      const repo = await bed.addRepo({ root: ROOT, userName: "Ada Lovelace" });
      for (const [id, prompt] of [
        ["0190a3c2-7b1e-7c00-8000-000000000001", "First task"],
        ["0190a3c2-7b1e-7c00-8000-000000000002", "Second task"],
      ] as const) {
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
            prompt,
            repoId: repo.id,
            session: firstSessionOf(id),
          }),
        );
      }

      const { tasks } = await bed.queries.execute(new ListTasksQuery());

      expect(tasks).toEqual([
        {
          id: "0190a3c2-7b1e-7c00-8000-000000000002",
          title: "Second task",
          pinned: false,
          pickedUp: null,
          orgId: null,
          sessions: [
            {
              id: firstSessionIdOf("0190a3c2-7b1e-7c00-8000-000000000002"),
              title: "Second task",
              status: "idle",
              markedUnread: false,
              state: "on",
              lastActiveAt: bed.clock.now(),
              conversationMissing: false,
              agent: "claude",
            },
          ],
          repoName: "platform",
          branch: "ada/second-task",
          worktree: {
            kind: "worktree",
            status: "ready",
            path: "/fake/home/Verdikt/worktrees/platform/second-task",
            failure: null,
          },
          state: "on",
        },
        expect.objectContaining({ title: "First task" }),
      ]);
    });

    it("lists the sessions of a task, the most recently created first", async () => {
      bed = await bootTaskCreation();
      const repo = await bed.addRepo({ root: ROOT });
      const taskId = "0190a3c2-7b1e-7c00-8000-000000000001";
      const laterId = "0190a3c2-7b1e-7c00-a000-000000000001";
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
          id: taskId,
          prompt: "Fix the login",
          repoId: repo.id,
          session: firstSessionOf(taskId),
        }),
      );
      bed.clock.advance(1000);
      await bed.module.get(SessionService).create({
        ...firstSessionOf(taskId),
        id: laterId,
        taskId,
        prompt: "\n  Write the tests\nfor the login",
      });

      const { tasks } = await bed.queries.execute(new ListTasksQuery());

      expect(
        tasks[0]?.sessions.map(({ id, title }) => ({ id, title })),
      ).toEqual([
        { id: laterId, title: "Write the tests" },
        { id: firstSessionIdOf(taskId), title: "Fix the login" },
      ]);
    });

    it("moves a created task by writing its place", async () => {
      bed = await bootTaskCreation();
      const repo = await bed.addRepo({ root: ROOT });
      const ids = [
        "0190a3c2-7b1e-7c00-8000-000000000001",
        "0190a3c2-7b1e-7c00-8000-000000000002",
        "0190a3c2-7b1e-7c00-8000-000000000003",
      ];
      for (const id of ids) {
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
            prompt: `Task ${id}`,
            repoId: repo.id,
            session: firstSessionOf(id),
          }),
        );
      }
      const [third, second, first] = (
        await bed.queries.execute(new ListTasksQuery())
      ).tasks.map((task) => task.id);

      await bed.commands.execute(
        new MoveTaskCommand({ taskId: third ?? "", beforeTaskId: null }),
      );

      const { tasks } = await bed.queries.execute(new ListTasksQuery());
      expect(tasks.map((task) => task.id)).toEqual([second, first, third]);
    });

    it("leaves an archived task out, and never moves it", async () => {
      bed = await bootTaskCreation();
      const repo = await bed.addRepo({ root: ROOT });
      const ids = [
        "0190a3c2-7b1e-7c00-8000-000000000001",
        "0190a3c2-7b1e-7c00-8000-000000000002",
        "0190a3c2-7b1e-7c00-8000-000000000003",
      ];
      for (const id of ids) {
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
            prompt: `Task ${id}`,
            repoId: repo.id,
            session: firstSessionOf(id),
          }),
        );
      }
      const repository = bed.module.get<symbol, TaskRepositoryPort>(
        TASK_REPOSITORY,
      );
      const archived = await repository.getById(ids[1] ?? "");
      archived?.archive({ documents: null }, bed.clock.now());
      if (archived !== null) await repository.save(archived);
      const archivedPosition = archived?.position;

      await bed.commands.execute(
        new MoveTaskCommand({ taskId: ids[2] ?? "", beforeTaskId: null }),
      );

      const { tasks } = await bed.queries.execute(new ListTasksQuery());
      expect(tasks.map((task) => task.id)).toEqual([ids[0], ids[2]]);
      expect((await repository.getById(ids[1] ?? ""))?.position).toBe(
        archivedPosition,
      );
    });
  });
});
