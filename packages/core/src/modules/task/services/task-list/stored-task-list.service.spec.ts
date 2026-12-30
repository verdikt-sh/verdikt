import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ofType } from "@nestjs/cqrs";
import { oneSpace } from "@repo/core/libs/space/space-read";
import { SessionService } from "@repo/core/modules/session/session.service";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { MoveTaskCommand } from "@repo/core/modules/task/commands/move-task/move-task.command";
import { PinTaskCommand } from "@repo/core/modules/task/commands/pin-task/pin-task.command";
import { RenameTaskCommand } from "@repo/core/modules/task/commands/rename-task/rename-task.command";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { TaskSavedEvent } from "@repo/core/modules/task/domain/task/task-saved.event";
import { TaskAggregate } from "@repo/core/modules/task/domain/task/task.aggregate";
import { ListArchivedQuery } from "@repo/core/modules/task/queries/list-archived/list-archived.query";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  bootTaskCreation,
  firstSessionOf,
  pickUpATask,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import {
  bootTeam,
  connectTeam,
  listedTasks,
  pullTheirs,
  startTheirSession,
  TEAM_ORG,
  type TeamBed,
  theirDocument,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LOWEST = "0190a3c2-7b1e-7c00-8000-000000000001";
const HIGHEST = "0190a3c2-7b1e-7c00-8000-000000000002";
const PICKED = "0190a3c2-7b1e-7c00-8000-000000000003";
const MADE = "0190a3c2-7b1e-7c00-8000-000000000004";

function settled(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

function heldTurnOff(sessions: SessionService): {
  asked: Promise<void>;
  release: () => void;
} {
  const turnOffAll = sessions.turnOffAll.bind(sessions);
  const asked = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();
  vi.spyOn(sessions, "turnOffAll").mockImplementationOnce(async (taskId) => {
    asked.resolve();
    await held.promise;
    return turnOffAll(taskId);
  });
  return { asked: asked.promise, release: held.resolve };
}

describe("StoredTaskListService", () => {
  let bed: TaskCreationBed;
  let tasks: TaskService;
  let repoId: string;

  beforeEach(async () => {
    bed = await bootTaskCreation();
    tasks = bed.module.get(TaskService);
    ({ id: repoId } = await bed.addRepo({ root: "/code/platform" }));
    for (const id of [LOWEST, HIGHEST]) {
      await bed.commands.execute(
        new CreateTaskCommand({
          labels: [],
          withoutTools: [],
          askToolsOf: [],
          stepsAgent: null,
          orgId: null,
          id,
          prompt: `Task ${id}`,
          repoId,
          startRef: null,
          inputs: null,
          from: "base",
          session: firstSessionOf(id),
        }),
      );
    }
    await pickUpATask(bed, { taskId: PICKED, repoId });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  async function listed(taskId: string) {
    const { tasks: all } = await bed.queries.execute(new ListTasksQuery());
    return all.find(({ id }) => id === taskId);
  }

  async function ownOrder(): Promise<string[]> {
    const { tasks: all } = await bed.queries.execute(new ListTasksQuery());
    return all.filter((task) => task.pickedUp === null).map(({ id }) => id);
  }

  function moveToTheTop(): Promise<void> {
    return bed.commands.execute(
      new MoveTaskCommand({ taskId: LOWEST, beforeTaskId: HIGHEST }),
    );
  }

  it("keeps the title a task takes while it moves", async () => {
    await Promise.all([
      moveToTheTop(),
      bed.commands.execute(
        new RenameTaskCommand({ taskId: LOWEST, title: "My own name" }),
      ),
    ]);

    await expect(listed(LOWEST)).resolves.toMatchObject({
      title: "My own name",
    });
    await expect(ownOrder()).resolves.toEqual([LOWEST, HIGHEST]);
  });

  it("saves the moved task alone", async () => {
    const saved: string[] = [];
    bed.events
      .pipe(ofType(TaskSavedEvent))
      .subscribe(({ taskIds }) => saved.push(...taskIds));

    await moveToTheTop();

    expect(saved).toEqual([LOWEST]);
  });

  it("keeps off a task renamed while the tasks left on turn off, under its new title", async () => {
    await Promise.all([
      bed.commands.execute(
        new RenameTaskCommand({ taskId: LOWEST, title: "My own name" }),
      ),
      tasks.turnOffLeftOn([HIGHEST, LOWEST, PICKED]),
    ]);

    await expect(tasks.turnedOnIds()).resolves.toEqual([]);
    await expect(listed(LOWEST)).resolves.toMatchObject({
      title: "My own name",
    });
  });

  it("turns no session off when a task turns on", async () => {
    await tasks.turnOff(LOWEST);
    const off = vi.spyOn(bed.module.get(SessionService), "turnOffAll");

    await expect(tasks.turnOn(LOWEST)).resolves.toBe(true);

    expect(off).not.toHaveBeenCalled();
  });

  it("counts no session for an archived task that has none", async () => {
    await bed.module.get<symbol, TaskRepositoryPort>(TASK_REPOSITORY).save(
      TaskAggregate.create({
        id: MADE,
        prompt: "Pulled",
        repoName: "platform",
        repoRemote: null,
        position: 5,
        ownership: { orgId: "local", owner: "me" },
        at: bed.clock.now(),
      }),
    );
    await tasks.archive(MADE, { documents: null });

    await expect(
      bed.queries.execute(new ListArchivedQuery({ space: oneSpace(null) })),
    ).resolves.toMatchObject({ tasks: [{ id: MADE, sessionCount: 0 }] });
  });

  it("keeps a task archived while it moves", async () => {
    const saved = bed.module.get<symbol, TaskRepositoryPort>(TASK_REPOSITORY);
    const findAll = saved.findAll.bind(saved);
    const read = Promise.withResolvers<void>();
    const held = Promise.withResolvers<void>();
    vi.spyOn(saved, "findAll").mockImplementation(async () => {
      const found = await findAll();
      read.resolve();
      await held.promise;
      return found;
    });
    const moved = moveToTheTop();
    await read.promise;
    const archived = tasks.archive(LOWEST, { documents: 1 });
    await settled();
    held.resolve();
    await Promise.allSettled([moved, archived]);

    await expect(tasks.isArchived(LOWEST)).resolves.toBe(true);
    await expect(ownOrder()).resolves.toEqual([HIGHEST]);
  });

  it("keeps the name and the change date of a task renamed while it takes its branch", async () => {
    const added = Promise.withResolvers<void>();
    const add = bed.git.addWorktree.bind(bed.git);
    bed.git.addWorktree = async (input) => {
      await added.promise;
      return add(input);
    };
    const created = bed.commands.execute(
      new CreateTaskCommand({
        labels: [],
        withoutTools: [],
        askToolsOf: [],
        stepsAgent: null,
        orgId: null,
        id: MADE,
        prompt: "Add dark mode",
        repoId,
        startRef: null,
        inputs: null,
        from: "base",
        session: firstSessionOf(MADE),
      }),
    );
    await vi.waitFor(async () => {
      await expect(listed(MADE)).resolves.toBeDefined();
    });
    bed.clock.advance(1000);
    await bed.commands.execute(
      new RenameTaskCommand({ taskId: MADE, title: "Dark mode" }),
    );
    const renamedAt = bed.clock.now();
    const pins: Promise<unknown>[] = [];
    const saved = bed.module.get<symbol, TaskRepositoryPort>(TASK_REPOSITORY);
    const getById = saved.getById.bind(saved);
    vi.spyOn(saved, "getById").mockImplementationOnce(async (id) => {
      const found = await getById(id);
      pins.push(bed.commands.execute(new PinTaskCommand({ taskId: MADE })));
      await settled();
      return found;
    });
    added.resolve();
    await created;
    await Promise.all(pins);

    await expect(listed(MADE)).resolves.toMatchObject({
      title: "Dark mode",
      branch: "fake/add-dark-mode",
      pinned: true,
    });
    const summary = (await tasks.summaries()).find(
      ({ taskId }) => taskId === MADE,
    );
    expect(summary?.updatedAt).toEqual(renamedAt);
  });

  it("keeps the new title of a picked-up task its member renames while its sessions turn off", async () => {
    const sessions = heldTurnOff(bed.module.get(SessionService));
    const ended = tasks.followMemberTask(PICKED, "archived");
    await sessions.asked;
    const retitled = tasks.retitlePickedUp(PICKED, "Their new title");
    await settled();
    sessions.release();
    await Promise.all([ended, retitled]);

    await expect(listed(PICKED)).resolves.toMatchObject({
      title: "Their new title",
      state: "off",
      pickedUp: { memberTaskState: "archived" },
    });
  });

  it("keeps a picked-up task put down while it follows the member's task folder", async () => {
    const sessions = heldTurnOff(bed.module.get(SessionService));
    const followed = tasks.followPickedUpFolder(PICKED, "ship-the-sync");
    await sessions.asked;
    const putDown = tasks.putDown(PICKED);
    await settled();
    sessions.release();
    await Promise.all([followed, putDown]);

    await expect(listed(PICKED)).resolves.toBeUndefined();
    await expect(tasks.stateOf(PICKED)).resolves.toBe("off");
  });

  it("keeps a picked-up task ended when its member renames and archives it at once", async () => {
    await Promise.all([
      tasks.retitlePickedUp(PICKED, "Their new title"),
      tasks.followMemberTask(PICKED, "archived"),
    ]);

    await expect(listed(PICKED)).resolves.toMatchObject({
      title: "Their new title",
      state: "off",
      pickedUp: { memberTaskState: "archived" },
    });
  });

  it("forgets the picked-up task of an organisation left while it turns", async () => {
    await Promise.all([
      tasks.turnOff(PICKED),
      tasks.leaveOrganisation("org-1", { orgId: "local", owner: "me" }),
    ]);

    await expect(tasks.isPickedUp(PICKED)).resolves.toBe(false);
  });
});

describe("StoredTaskListService, when the member of a task I picked up archives it", () => {
  let directory: string;
  let bed: TeamBed;

  beforeEach(async () => {
    directory = await realpath(
      await mkdtemp(join(tmpdir(), "verdikt-task-list-")),
    );
    bed = await bootTeam({ directory });
    await connectTeam(bed);
    const repo = await bed.addRepo({ root: "/code/platform" });
    await pullTheirs(bed, { tasks: [theirTask(1)] });
    await bed.module.get(TaskService).pickUp({
      taskId: theirTaskId(1),
      repoId: repo.id,
      orgId: TEAM_ORG,
      memberId: "member-grace",
      memberName: "Grace",
      title: "Their task 1",
      taskFolder: null,
      memberTaskState: "on",
      lockedCopies: () => Promise.resolve(null),
    });
    await startTheirSession(bed);
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("keeps the end of the task that comes while its sessions turn off to follow its folder", async () => {
    const stopping = heldTurnOff(bed.module.get(SessionService));
    await pullTheirs(bed, {
      tasks: [theirTask(1)],
      documents: [
        theirDocument(1, {
          taskId: theirTaskId(1),
          path: ".verdikt/tasks/ship-the-sync/plan.md",
        }),
      ],
    });
    await stopping.asked;

    await pullTheirs(bed, {
      tasks: [
        theirTask(1, {
          archivedAt: "2026-11-04T09:00:00.000Z",
          updatedAt: "2026-11-04T09:00:00.000Z",
        }),
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    stopping.release();

    await vi.waitFor(async () => {
      await expect(
        bed.module.get(TaskService).pickedUp(),
      ).resolves.toMatchObject([{ taskFolder: "ship-the-sync" }]);
      await expect(listedTasks(bed)).resolves.toMatchObject([
        { state: "off", pickedUp: { memberTaskState: "archived" } },
      ]);
    });
  });
});
