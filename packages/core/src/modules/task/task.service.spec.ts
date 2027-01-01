import { ofType } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { PinTaskCommand } from "@repo/core/modules/task/commands/pin-task/pin-task.command";
import { TurnTaskCommand } from "@repo/core/modules/task/commands/turn-task/turn-task.command";
import {
  TASK_DB,
  type TaskDb,
} from "@repo/core/modules/task/database/task.tables";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { TaskMovedToOrganisationEvent } from "@repo/core/modules/task/domain/task/task-moved-to-organisation.event";
import { TaskSavedEvent } from "@repo/core/modules/task/domain/task/task-saved.event";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import { TaskOrganisationService } from "@repo/core/modules/task/services/task-organisation/task-organisation.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootTaskCreation,
  createTaskInRepo,
  firstSessionOf,
  pickUpATask,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";

function id(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-00000000000${String(index)}`;
}

describe("TaskService", () => {
  let bed: TaskCreationBed;
  let db: TaskDb;

  beforeEach(async () => {
    bed = await bootTaskCreation();
    db = bed.module.get<symbol, TaskDb>(TASK_DB);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  async function spaceOf(taskId: string): Promise<string | null> {
    const spaces = bed.module.get(TaskOrganisationService);
    return (await spaces.spacesOf([taskId])).get(taskId) ?? null;
  }

  async function branchOnRow(): Promise<string | null> {
    const row = await db
      .selectFrom("task")
      .select("branch")
      .where("id", "=", TASK_ID)
      .executeTakeFirstOrThrow();
    return row.branch;
  }

  it("gives a task the branch of its ready worktree when the host stopped before the task kept it", async () => {
    const repo = await bed.addRepo({ root: "/code/platform", userName: "Ada" });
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
        id: TASK_ID,
        prompt: "Fix the login",
        repoId: repo.id,
        session: firstSessionOf(TASK_ID),
      }),
    );
    await db.updateTable("task").set({ branch: null }).execute();

    await bed.module.get(TaskService).onApplicationBootstrap();

    await expect(branchOnRow()).resolves.toBe("ada/fix-the-login");
  });

  it("leaves without a branch a task whose worktree failed", async () => {
    const repo = await bed.addRepo({ root: "/code/platform", userName: "Ada" });
    bed.git.removeRepository("/code/platform");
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
        id: TASK_ID,
        prompt: "Fix the login",
        repoId: repo.id,
        session: firstSessionOf(TASK_ID),
      }),
    );

    await bed.module.get(TaskService).onApplicationBootstrap();

    await expect(branchOnRow()).resolves.toBeNull();
  });

  it("reads the state of a task, and reads a task the table does not have as on", async () => {
    const repo = await bed.addRepo({ root: "/code/platform", userName: "Ada" });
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
        id: TASK_ID,
        prompt: "Fix the login",
        repoId: repo.id,
        session: firstSessionOf(TASK_ID),
      }),
    );
    const tasks = bed.module.get(TaskService);

    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("on");
    await bed.commands.execute(
      new TurnTaskCommand({ taskId: TASK_ID, state: "off" }),
    );
    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("off");
    await expect(
      tasks.stateOf("0190a3c2-7b1e-7c00-8000-0000000000ff"),
    ).resolves.toBe("on");
  });

  it("reads the state of a task I picked up, and reads it off once put down", async () => {
    const repo = await bed.addRepo({ root: "/code/platform", userName: "Ada" });
    await pickUpATask(bed, { taskId: TASK_ID, repoId: repo.id });
    const tasks = bed.module.get(TaskService);

    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("on");
    await tasks.turnOff(TASK_ID);
    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("off");
    await tasks.turnOn(TASK_ID);
    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("on");
    await tasks.putDown(TASK_ID);
    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("off");
  });

  it("says the organisation and the member of each task, and which are mine, one put down included", async () => {
    const repo = await bed.addRepo({ root: "/code/platform", userName: "Ada" });
    await bed.commands.execute(
      new CreateTaskCommand({
        startRef: null,
        inputs: null,
        labels: [],
        withoutTools: [],
        askToolsOf: [],
        stepsAgent: null,
        from: "base",
        orgId: null,
        id: id(1),
        prompt: "Fix the login",
        repoId: repo.id,
        session: firstSessionOf(id(1)),
      }),
    );
    await pickUpATask(bed, { taskId: id(2), repoId: repo.id });
    const tasks = bed.module.get(TaskService);
    await tasks.putDown(id(2));
    const me = await bed.module
      .get(PreferenceService)
      .writeIdentity(new Date(), null);

    const facts = await tasks.factsOf([id(1), id(2), id(3)]);
    expect(Object.fromEntries(facts)).toEqual({
      [id(1)]: {
        orgId: me.orgId,
        owner: me.owner,
        mine: true,
        title: "Fix the login",
        repoName: "platform",
        listed: true,
      },
      [id(2)]: expect.objectContaining({
        orgId: "org-1",
        owner: "member-grace",
        mine: false,
        listed: false,
      }),
    });
  });

  it("reads a task I picked up as off once its member task has ended", async () => {
    const repo = await bed.addRepo({ root: "/code/platform", userName: "Ada" });
    await pickUpATask(bed, { taskId: TASK_ID, repoId: repo.id });
    const tasks = bed.module.get(TaskService);

    await tasks.followMemberTask(TASK_ID, "gone");

    await expect(tasks.stateOf(TASK_ID)).resolves.toBe("off");
  });

  it("lists the tasks that are on: mine not archived, and those I picked up that are on, not put down and not ended", async () => {
    const repo = await bed.addRepo({ root: "/code/platform", userName: "Ada" });
    for (const index of [1, 2, 3]) {
      await bed.commands.execute(
        new CreateTaskCommand({
          labels: [],
          withoutTools: [],
          askToolsOf: [],
          stepsAgent: null,
          startRef: null,
          inputs: null,
          from: "base",
          id: id(index),
          orgId: null,
          prompt: `My task ${String(index)}`,
          repoId: repo.id,
          session: firstSessionOf(id(index)),
        }),
      );
    }
    for (const index of [4, 5, 6, 7]) {
      await pickUpATask(bed, { taskId: id(index), repoId: repo.id });
    }
    const tasks = bed.module.get(TaskService);
    await tasks.turnOff(id(2));
    await tasks.archive(id(3), { documents: null });
    await tasks.turnOff(id(5));
    await tasks.putDown(id(6));
    await tasks.followMemberTask(id(7), "archived");

    await expect(tasks.turnedOnIds()).resolves.toEqual([id(1), id(4)]);
  });

  it("reads an archived task as off, whatever it was before", async () => {
    const repo = await bed.addRepo({ root: "/code/platform", userName: "Ada" });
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
        id: TASK_ID,
        prompt: "Fix the login",
        repoId: repo.id,
        session: firstSessionOf(TASK_ID),
      }),
    );
    const repository = bed.module.get<symbol, TaskRepositoryPort>(
      TASK_REPOSITORY,
    );
    const task = await repository.getById(TASK_ID);
    task?.archive({ documents: null }, bed.clock.now());
    if (task !== null) await repository.save(task);

    await expect(bed.module.get(TaskService).stateOf(TASK_ID)).resolves.toBe(
      "off",
    );
  });

  async function created(): Promise<TaskService> {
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
        id: TASK_ID,
        prompt: "Fix the login",
        repoId: repo.id,
        session: firstSessionOf(TASK_ID),
      }),
    );
    return bed.module.get(TaskService);
  }

  function announced(): TaskStateChangedEvent[] {
    const seen: TaskStateChangedEvent[] = [];
    bed.events.pipe(ofType(TaskStateChangedEvent)).subscribe((event) => {
      seen.push(event);
    });
    return seen;
  }

  async function rowOf(
    taskId: string,
  ): Promise<{ position: number; pinned: number | boolean; state: string }> {
    return db
      .selectFrom("task")
      .select(["position", "pinned", "state"])
      .where("id", "=", taskId)
      .executeTakeFirstOrThrow();
  }

  it("gives the organisation and the owner a task was written for, archived or not, and none for a task it does not have", async () => {
    const tasks = await created();
    const identity = await bed.module
      .get(PreferenceService)
      .writeIdentity(new Date(), null);

    await expect(tasks.ownershipOf(TASK_ID)).resolves.toEqual({
      orgId: identity.orgId,
      owner: identity.owner,
    });
    await tasks.archive(TASK_ID, { documents: 0 });
    await expect(tasks.ownershipOf(TASK_ID)).resolves.toEqual({
      orgId: identity.orgId,
      owner: identity.owner,
    });
    await expect(
      tasks.ownershipOf("0190a3c2-7b1e-7c00-8000-0000000000ff"),
    ).resolves.toBeNull();
  });

  it("gives the organisation, the owner and the stored visibility a task is shared with, and none for a task it does not have", async () => {
    const tasks = await created();
    const identity = await bed.module
      .get(PreferenceService)
      .writeIdentity(new Date(), null);
    const { visibility } = await db
      .selectFrom("task")
      .select("visibility")
      .where("id", "=", TASK_ID)
      .executeTakeFirstOrThrow();

    await expect(
      tasks.sharingsOf([TASK_ID, "0190a3c2-7b1e-7c00-8000-0000000000ff"]),
    ).resolves.toEqual(
      new Map([
        [TASK_ID, { orgId: identity.orgId, owner: identity.owner, visibility }],
      ]),
    );
  });

  it("sums up every live task, then every archived one", async () => {
    const OTHER_ID = "0190a3c2-7b1e-7c00-8000-000000000003";
    const tasks = await created();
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
        id: OTHER_ID,
        prompt: "Add dark mode",
        repoId: (await bed.addRepo({ root: "/code/other" })).id,
        session: firstSessionOf(OTHER_ID),
      }),
    );
    await tasks.archive(TASK_ID, { documents: 2 });

    const summaries = await tasks.summaries();

    expect(
      summaries.map(({ taskId, archived, title, state, archivedAt }) => ({
        taskId,
        archived,
        title,
        state,
        archived_at: archivedAt === null ? null : "set",
      })),
    ).toEqual([
      {
        taskId: OTHER_ID,
        archived: false,
        title: "Add dark mode",
        state: "on",
        archived_at: null,
      },
      {
        taskId: TASK_ID,
        archived: true,
        title: "Fix the login",
        state: "off",
        archived_at: "set",
      },
    ]);
    expect(summaries[0]?.repoName).toBe("other");
    expect(summaries[0]?.createdAt).toBeInstanceOf(Date);
  });

  describe("originOf", () => {
    const ORG_ID = "0190a3c2-7b1e-7c00-8000-0000000000aa";
    const OWNER = "0190a3c2-7b1e-7c00-8000-0000000000bb";
    const ORIGIN = "git@github.com:northwind/platform.git";

    function createdInPlatform(orgId: string | null = null): Promise<void> {
      return createTaskInRepo(bed, {
        taskId: TASK_ID,
        root: "/code/platform",
        originUrl: ORIGIN,
        orgId,
      });
    }

    it("gives a task of one's own made solo no organisation, with its owner and repository", async () => {
      await createdInPlatform();
      const local = await bed.module
        .get(PreferenceService)
        .localIdentity(new Date());

      await expect(
        bed.module.get(TaskService).originOf(TASK_ID),
      ).resolves.toEqual({
        orgId: null,
        owner: local.owner,
        repo: { name: "platform", remote: "github.com/northwind/platform" },
      });
    });

    it("gives a task of one's own made in an organisation that organisation", async () => {
      await bed.module
        .get(PreferenceService)
        .attachOrganisation({ orgId: ORG_ID, owner: OWNER });
      await createdInPlatform(ORG_ID);

      await expect(
        bed.module.get(TaskService).originOf(TASK_ID),
      ).resolves.toEqual({
        orgId: ORG_ID,
        owner: OWNER,
        repo: { name: "platform", remote: "github.com/northwind/platform" },
      });
    });

    it("gives a picked up task its organisation, the member who works on it, and the repository it runs in", async () => {
      await bed.module
        .get(PreferenceService)
        .attachOrganisation({ orgId: ORG_ID, owner: OWNER });
      const repo = await bed.addRepo({
        root: "/code/other",
        originUrl: ORIGIN,
      });
      await bed.module.get(TaskService).pickUp({
        taskId: TASK_ID,
        repoId: repo.id,
        orgId: ORG_ID,
        memberId: "0190a3c2-7b1e-7c00-8000-0000000000cc",
        memberName: "Grace",
        title: "Their plan",
        taskFolder: null,
        memberTaskState: "on",
        lockedCopies: () => Promise.resolve(null),
      });

      await expect(
        bed.module.get(TaskService).originOf(TASK_ID),
      ).resolves.toEqual({
        orgId: ORG_ID,
        owner: OWNER,
        repo: { name: "other", remote: "github.com/northwind/platform" },
      });
    });

    it("gives no origin for a task it does not know", async () => {
      await expect(
        bed.module.get(TaskService).originOf(TASK_ID),
      ).resolves.toBeNull();
    });
  });

  describe("restore", () => {
    const OTHER_ID = "0190a3c2-7b1e-7c00-8000-000000000002";

    it("puts an archived task back off, above every task, with its pin, and announces nothing", async () => {
      const tasks = await created();
      await bed.commands.execute(new PinTaskCommand({ taskId: TASK_ID }));
      await tasks.archive(TASK_ID, { documents: 2 });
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
          id: OTHER_ID,
          prompt: "Add dark mode",
          repoId: (await bed.addRepo({ root: "/code/other" })).id,
          session: firstSessionOf(OTHER_ID),
        }),
      );
      const seen = announced();

      const restored = await tasks.restore(TASK_ID);

      expect([restored.id, restored.state, restored.pinned]).toEqual([
        TASK_ID,
        "off",
        true,
      ]);
      await expect(tasks.isArchived(TASK_ID)).resolves.toBe(false);
      const [row, other] = await Promise.all([rowOf(TASK_ID), rowOf(OTHER_ID)]);
      expect(row.state).toBe("off");
      expect(row.position).toBeLessThan(other.position);
      expect(seen).toEqual([]);
      const { tasks: listed } = await bed.queries.execute(new ListTasksQuery());
      expect(listed.map((task) => task.id)).toContain(TASK_ID);
    });

    it("answers a task that is not archived as it is, without moving it", async () => {
      const tasks = await created();
      const before = await rowOf(TASK_ID);

      const restored = await tasks.restore(TASK_ID);

      expect(restored.state).toBe("on");
      await expect(rowOf(TASK_ID)).resolves.toEqual(before);
    });

    it("refuses a task the table does not have", async () => {
      const tasks = await created();

      await expect(
        tasks.restore("0190a3c2-7b1e-7c00-8000-0000000000ff"),
      ).rejects.toBeInstanceOf(ArgumentInvalidException);
    });
  });

  describe("turnOn", () => {
    it("says whether it turned the task on, and announces only that turn", async () => {
      const tasks = await created();
      await bed.commands.execute(
        new TurnTaskCommand({ taskId: TASK_ID, state: "off" }),
      );
      const seen = announced();

      await expect(tasks.turnOn(TASK_ID)).resolves.toBe(true);
      await expect(tasks.turnOn(TASK_ID)).resolves.toBe(false);

      expect(seen).toEqual([new TaskStateChangedEvent(TASK_ID, "on")]);
    });
  });

  describe("turnOff", () => {
    it("says whether it turned the task off, and announces only that turn", async () => {
      const tasks = await created();
      const seen = announced();

      await expect(tasks.turnOff(TASK_ID)).resolves.toBe(true);
      await expect(tasks.turnOff(TASK_ID)).resolves.toBe(false);

      expect(seen).toEqual([new TaskStateChangedEvent(TASK_ID, "off")]);
      await expect(tasks.stateOf(TASK_ID)).resolves.toBe("off");
    });
  });

  describe("archive", () => {
    it("archives a task on once: its sessions go off, it leaves the list and is announced off", async () => {
      const tasks = await created();
      const seen = announced();

      await expect(tasks.isArchived(TASK_ID)).resolves.toBe(false);
      await expect(tasks.archive(TASK_ID, { documents: 3 })).resolves.toBe(
        true,
      );
      await expect(tasks.archive(TASK_ID, { documents: 3 })).resolves.toBe(
        false,
      );

      await expect(tasks.isArchived(TASK_ID)).resolves.toBe(true);
      expect(seen).toEqual([new TaskStateChangedEvent(TASK_ID, "off")]);
      const { tasks: listed } = await bed.queries.execute(new ListTasksQuery());
      expect(listed).toEqual([]);
      const row = await db
        .selectFrom("task")
        .select(["archived_documents", "state"])
        .where("id", "=", TASK_ID)
        .executeTakeFirstOrThrow();
      expect(row).toEqual({ archived_documents: 3, state: "archived" });
      const sessions = await bed.module.get(SessionService).forTasks([TASK_ID]);
      expect(sessions.get(TASK_ID)?.map((session) => session.state)).toEqual([
        "off",
      ]);
    });

    it("announces nothing when the task archived was already off", async () => {
      const tasks = await created();
      await bed.commands.execute(
        new TurnTaskCommand({ taskId: TASK_ID, state: "off" }),
      );
      const seen = announced();

      await tasks.archive(TASK_ID, { documents: null });

      expect(seen).toEqual([]);
    });

    it("refuses a task the table does not have", async () => {
      const tasks = await created();

      await expect(
        tasks.archive("0190a3c2-7b1e-7c00-8000-0000000000ff", {
          documents: null,
        }),
      ).rejects.toBeInstanceOf(ArgumentInvalidException);
      await expect(
        tasks.isArchived("0190a3c2-7b1e-7c00-8000-0000000000ff"),
      ).resolves.toBe(false);
    });
  });

  it("names the owner, the title and the archive of every task of mine, and nothing of a task it does not have", async () => {
    const tasks = await created();
    const identity = await bed.module
      .get(PreferenceService)
      .writeIdentity(new Date(), null);
    const mine = { orgId: identity.orgId, owner: identity.owner };
    const repo = await bed.addRepo({ root: "/code/other" });
    await bed.commands.execute(
      new CreateTaskCommand({
        labels: [],
        withoutTools: [],
        askToolsOf: [],
        stepsAgent: null,
        orgId: null,
        id: id(2),
        prompt: "Add dark mode",
        repoId: repo.id,
        startRef: null,
        inputs: null,
        from: "base",
        session: firstSessionOf(id(2)),
      }),
    );
    await tasks.archive(TASK_ID, { documents: 0 });

    await expect(tasks.owners()).resolves.toEqual([
      { taskId: id(2), ...mine },
      { taskId: TASK_ID, ...mine },
    ]);
    await expect(tasks.ownersAmong([TASK_ID, id(9)])).resolves.toEqual([
      { taskId: TASK_ID, ...mine },
    ]);
    await expect(tasks.shareable()).resolves.toEqual([
      { taskId: id(2), archived: false },
      { taskId: TASK_ID, archived: true },
    ]);
    await expect(tasks.ownerOf(TASK_ID)).resolves.toEqual(mine);
    await expect(tasks.titleOf(TASK_ID)).resolves.toBe("Fix the login");
    await expect(tasks.ownerOf(id(9))).resolves.toBeNull();
    await expect(tasks.titleOf(id(9))).resolves.toBeNull();
  });

  it("tells of a task its title, its repository, whose it is and whether it is listed", async () => {
    const tasks = await created();
    const platform = await bed.addRepo({ root: "/code/platform" });
    await pickUpATask(bed, { taskId: id(2), repoId: platform.id });
    const own = { mine: true, title: "Fix the login" };

    const known = await tasks.factsOf([TASK_ID, id(2), id(9)]);
    expect(known.get(TASK_ID)).toMatchObject({ ...own, listed: true });
    expect(known.get(id(2))).toMatchObject({ mine: false, listed: true });
    expect(known.has(id(9))).toBe(false);

    await tasks.archive(TASK_ID, { documents: 0 });
    const every = await tasks.factsOf(null);
    expect(every.get(TASK_ID)).toMatchObject({ ...own, listed: false });
    expect([...every.keys()].toSorted()).toEqual([TASK_ID, id(2)].toSorted());
  });

  it("starts, and logs, when the branches of new tasks cannot be read", async () => {
    const tasks = await created();
    await db.updateTable("task").set({ branch: null }).execute();
    vi.spyOn(bed.module.get(WorktreeService), "forTasks").mockRejectedValueOnce(
      new Error("the table is locked"),
    );

    await expect(tasks.onApplicationBootstrap()).resolves.toBeUndefined();

    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        level: "error",
        message: "the branches of new tasks could not be restored",
      }),
    );
  });

  it("writes only the tasks whose branch it gives back at the start", async () => {
    const tasks = await created();
    const saved: string[] = [];
    bed.events
      .pipe(ofType(TaskSavedEvent))
      .subscribe(({ taskIds }) => saved.push(...taskIds));

    await tasks.onApplicationBootstrap();

    expect(saved).toEqual([]);
  });

  describe("moveToOrganisation", () => {
    const ORG_ID = "0190a3c2-7b1e-7c00-8000-0000000000aa";
    const OWNER = "0190a3c2-7b1e-7c00-8000-0000000000bb";
    const CONNECTION: Awaited<ReturnType<ServerService["connection"]>> = {
      orgId: ORG_ID,
      session: {
        organisation: "Northwind",
        organisationId: ORG_ID,
        memberId: OWNER,
        email: "ada@northwind.test",
        role: "member",
        documents: null,
        origin: "https://northwind.test",
        host: "northwind.test",
        token: "a-token",
      },
      link: "reachable",
      incompatibility: null,
    };

    async function connected(): Promise<TaskService> {
      const tasks = await created();
      await bed.module
        .get(PreferenceService)
        .attachOrganisation({ orgId: ORG_ID, owner: OWNER });
      vi.spyOn(bed.module.get(ServerService), "connection").mockResolvedValue(
        CONNECTION,
      );
      return tasks;
    }

    it("announces the move once, with the owners before and after", async () => {
      const tasks = await connected();
      const from = await tasks.ownerOf(TASK_ID);
      const seen: object[] = [];
      bed.events
        .pipe(ofType(TaskMovedToOrganisationEvent))
        .subscribe((event) => seen.push(event));

      await tasks.moveToOrganisation({ taskId: TASK_ID, orgId: ORG_ID });
      await expect(
        tasks.moveToOrganisation({ taskId: TASK_ID, orgId: ORG_ID }),
      ).rejects.toMatchObject({ code: "TASK.NOT_PERSONAL" });

      expect(seen).toEqual([
        { taskId: TASK_ID, from, to: { orgId: ORG_ID, owner: OWNER } },
      ]);
    });

    it("gives each task the account of its own space, which follows the task when it moves and comes back", async () => {
      const accounts = bed.module.get(AgentAccountService);
      const moved = vi.spyOn(accounts, "moved");
      const tasks = await connected();
      await expect(spaceOf(TASK_ID)).resolves.toBeNull();

      await tasks.moveToOrganisation({ taskId: TASK_ID, orgId: ORG_ID });
      await expect(spaceOf(TASK_ID)).resolves.toBe(ORG_ID);
      expect(moved).toHaveBeenCalledTimes(1);

      await tasks.leaveOrganisation(ORG_ID, { orgId: "local", owner: "me" });
      await expect(spaceOf(TASK_ID)).resolves.toBeNull();
      expect(moved).toHaveBeenCalledTimes(2);
    });

    it("knows the space of a task still being created, and of one I picked up", async () => {
      await connected();
      const spaces = bed.module.get(TaskOrganisationService);
      spaces.created(id(7), { orgId: ORG_ID, owner: OWNER });
      await expect(spaceOf(id(7))).resolves.toBe(ORG_ID);
      await expect(spaceOf(id(8))).resolves.toBeNull();
    });

    it("refuses a task it does not have, and an organisation attached but no longer connected", async () => {
      const tasks = await connected();

      await expect(
        tasks.moveToOrganisation({ taskId: id(9), orgId: ORG_ID }),
      ).rejects.toBeInstanceOf(ArgumentInvalidException);
      vi.mocked(bed.module.get(ServerService).connection).mockResolvedValue(
        null,
      );
      await expect(
        tasks.moveToOrganisation({ taskId: TASK_ID, orgId: ORG_ID }),
      ).rejects.toMatchObject({ code: "TASK.ORGANISATION_NOT_CONNECTED" });
    });

    it("comes back to Personal when I leave the organisation", async () => {
      const tasks = await connected();
      const personal = { orgId: "local", owner: "me" };
      await tasks.moveToOrganisation({ taskId: TASK_ID, orgId: ORG_ID });

      await tasks.leaveOrganisation(ORG_ID, personal);

      await expect(tasks.ownerOf(TASK_ID)).resolves.toEqual(personal);
    });
  });

  describe("applyRemote", () => {
    it("writes a pulled task over the one of its organisation here, and skips a row it cannot read", async () => {
      const tasks = await created();
      await db.updateTable("task").set({ org_id: "org" }).execute();

      await expect(
        tasks.applyRemote({
          orgId: "org",
          rows: [pulled("Renamed elsewhere"), { id: TASK_ID, title: 4 }],
        }),
      ).resolves.toBeUndefined();

      const { tasks: listed } = await bed.queries.execute(new ListTasksQuery());
      expect(listed.map((task) => [task.title, task.pinned])).toEqual([
        ["Renamed elsewhere", true],
      ]);
    });
  });

  it("tells the tasks still open from the archived and the unknown ones", async () => {
    await createTaskInRepo(bed, {
      taskId: id(1),
      root: "/code/one",
      originUrl: "git@github.com:northwind/one.git",
    });
    await createTaskInRepo(bed, {
      taskId: id(2),
      root: "/code/two",
      originUrl: "git@github.com:northwind/two.git",
    });
    const tasks = bed.module.get(TaskService);
    await tasks.archive(id(2), { documents: null });

    expect(await tasks.liveIds()).toEqual([id(1)]);
    expect(await tasks.placesOf([id(1), id(2), id(3)])).toEqual(
      new Map([
        [id(1), "live"],
        [id(2), "archived"],
      ]),
    );
  });
});

function pulled(title: string): Record<string, unknown> {
  return {
    id: TASK_ID,
    owner: "someone-else",
    visibility: "organization",
    createdAt: "2026-11-14T10:00:00.000Z",
    updatedAt: "2026-11-30T10:00:00.000Z",
    deletedAt: null,
    title,
    repoName: "platform",
    branch: null,
    position: 0,
    state: "on",
    pinned: true,
    archivedAt: null,
    archivedDocuments: null,
  };
}
