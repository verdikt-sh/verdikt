import { ofType } from "@nestjs/cqrs";
import {
  ArgumentInvalidException,
  GitMissingException,
  GitTooOldException,
} from "@repo/core/libs/exceptions/exception";
import type { GitFetchOutcome } from "@repo/core/modules/git/git.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { SessionService } from "@repo/core/modules/session/session.service";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import {
  TASK_DB,
  type TaskDb,
} from "@repo/core/modules/task/database/task.tables";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { TaskLabelsAskedEvent } from "@repo/core/modules/task/domain/task/task-labels-asked.event";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeReadyEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-ready.event";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootTaskCreation,
  FAKE_CLAUDE,
  FAKE_GIT,
  FAKE_HEAD,
  firstSessionIdOf,
  firstSessionOf,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { leaveWhileSessionStarts } from "@repo/core/test-utils/task-leave-testing";
import type { Label } from "@repo/sdk/label";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ROOT = "/code/platform";
const WORKTREES = "/fake/home/Verdikt/worktrees/platform";
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const OTHER_ID = "0190a3c2-7b1e-7c00-8000-000000000002";
const PROMPT = "Rate limit the public API\n\nUse a token bucket.";

describe("CreateTaskCommandHandler", () => {
  let bed: TaskCreationBed;
  let repoId: string;
  let ready: WorktreeReadyEvent[];

  beforeEach(async () => {
    bed = await bootTaskCreation();
    const repo = await bed.addRepo({
      root: ROOT,
      userName: "Ada Lovelace",
      originHead: "origin/main",
      branches: ["main"],
    });
    repoId = repo.id;
    ready = [];
    bed.events.pipe(ofType(WorktreeReadyEvent)).subscribe((event) => {
      ready.push(event);
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function create(id = TASK_ID, prompt = PROMPT) {
    return bed.commands.execute(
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
        repoId,
        session: firstSessionOf(id),
      }),
    );
  }

  function commitsAtAdd(): (string | null)[] {
    const commits: (string | null)[] = [];
    const add = bed.git.addWorktree.bind(bed.git);
    vi.spyOn(bed.git, "addWorktree").mockImplementation(async (input) => {
      commits.push((await bed.git.baseRef(input))?.commit ?? null);
      return add(input);
    });
    return commits;
  }

  function createLabelled(...labels: Label[]) {
    return bed.commands.execute(
      new CreateTaskCommand({
        startRef: null,
        inputs: null,
        from: "base",
        orgId: null,
        id: TASK_ID,
        prompt: PROMPT,
        repoId,
        session: firstSessionOf(TASK_ID),
        labels,
        withoutTools: [],
        askToolsOf: [],
        stepsAgent: null,
      }),
    );
  }

  function labelsAsked(): TaskLabelsAskedEvent[] {
    const asked: TaskLabelsAskedEvent[] = [];
    bed.events.pipe(ofType(TaskLabelsAskedEvent)).subscribe((event) => {
      asked.push(event);
    });
    return asked;
  }

  async function failedWith(): Promise<unknown> {
    const task = await create();
    expect(task.branch).toBeNull();
    expect(ready).toEqual([]);
    const { tasks } = await bed.queries.execute(new ListTasksQuery());
    expect(tasks.map((listed) => listed.id)).toEqual([TASK_ID]);
    return task.worktree;
  }

  it("creates the task with its worktree on a branch of the user's first name, locked for the task", async () => {
    const task = await create();

    expect(task).toEqual({
      id: TASK_ID,
      title: "Rate limit the public API",
      pinned: false,
      pickedUp: null,
      orgId: null,
      sessions: [
        {
          id: firstSessionIdOf(TASK_ID),
          title: "Rate limit the public API",
          status: "idle",
          markedUnread: false,
          state: "on",
          lastActiveAt: bed.clock.now(),
          conversationMissing: false,
          agent: "claude",
        },
      ],
      repoName: "platform",
      branch: "ada/rate-limit-the-public-api",
      worktree: {
        kind: "worktree",
        status: "ready",
        path: `${WORKTREES}/rate-limit-the-public-api`,
        failure: null,
      },
      state: "on",
      flowStep: null,
    });
    expect(bed.git.worktreesOf(ROOT)).toEqual([
      {
        path: `${WORKTREES}/rate-limit-the-public-api`,
        branch: "ada/rate-limit-the-public-api",
        lockReason: `verdikt:${TASK_ID}`,
      },
    ]);
  });

  it("keeps the remote its repo's origin points to, so a colleague's clone finds the task", async () => {
    const cloned = await bed.addRepo({
      root: "/code/cloned",
      originUrl: "git@GitHub.com:verdikt-sh/verdikt.git",
    });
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
        prompt: PROMPT,
        repoId: cloned.id,
        session: firstSessionOf(OTHER_ID),
      }),
    );
    await create();

    const tasks = bed.module.get<symbol, TaskRepositoryPort>(TASK_REPOSITORY);
    expect((await tasks.getById(OTHER_ID))?.repoRemote).toBe(
      "github.com/verdikt-sh/verdikt",
    );
    expect((await tasks.getById(TASK_ID))?.repoRemote).toBeNull();
  });

  it("keeps the first session with the prompt and the choices it was given, before the worktree is made", async () => {
    const sessions: string[][] = [];
    vi.spyOn(bed.git, "worktrees").mockImplementation(async () => {
      const found = await bed.module.get(SessionService).forTasks([TASK_ID]);
      sessions.push((found.get(TASK_ID) ?? []).map((session) => session.id));
      return [];
    });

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
        prompt: PROMPT,
        repoId,
        session: firstSessionOf(TASK_ID, {
          model: "sonnet",
          effort: "max",
          permissionMode: "ask",
          fastMode: true,
        }),
      }),
    );

    expect(sessions).toEqual([[firstSessionIdOf(TASK_ID)]]);
    const start = await bed.module
      .get(SessionService)
      .startOf(firstSessionIdOf(TASK_ID));
    expect(start).toEqual({
      taskId: TASK_ID,
      laneId: null,
      command: FAKE_CLAUDE.path,
      args: [
        "--session-id",
        expect.any(String),
        "--permission-mode",
        "default",
        "--model",
        "sonnet",
        "--effort",
        "max",
        "--settings",
        expect.stringContaining('"hooks":'),
        "--append-system-prompt",
        expect.stringMatching(/^You are running inside Verdikt/u),
        "--",
        PROMPT,
      ],
      env: {
        VERDIKT_HOOK_TOKEN: expect.any(String),
        VERDIKT_HOOK_URL: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/u),
      },
      tellsStatus: true,
      requireIn: expect.any(Function),
    });
  });

  it("refuses a first session whose id is taken, and keeps no task", async () => {
    await create();

    await expect(
      bed.commands.execute(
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
          prompt: PROMPT,
          repoId,
          session: firstSessionOf(TASK_ID),
        }),
      ),
    ).rejects.toBeInstanceOf(ArgumentInvalidException);
    const { tasks } = await bed.queries.execute(new ListTasksQuery());
    expect(tasks.map((task) => task.id)).toEqual([TASK_ID]);
  });

  it("branches off origin/HEAD", async () => {
    const add = vi.spyOn(bed.git, "addWorktree");

    await create();

    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ base: "origin/main", git: FAKE_GIT }),
    );
  });

  describe("the remote it starts from", () => {
    const PUSHED = "c".repeat(40);

    it("is fetched before each worktree is made, even right after the last fetch", async () => {
      const commits = commitsAtAdd();
      bed.git.pushToOrigin({ root: ROOT, commit: PUSHED, tree: {} });
      await create();
      const pushedSince = "d".repeat(40);
      bed.git.pushToOrigin({ root: ROOT, commit: pushedSince, tree: {} });

      await create(OTHER_ID);

      expect(commits).toEqual([PUSHED, pushedSince]);
      expect(bed.git.fetchesOf(ROOT)).toBe(2);
    });

    it("is left as last fetched when it cannot be reached, and the worktree is made all the same", async () => {
      const commits = commitsAtAdd();
      bed.git.pushToOrigin({ root: ROOT, commit: PUSHED, tree: {} });
      vi.spyOn(bed.git, "fetch").mockResolvedValue("unheard");

      const task = await create();

      expect(task.worktree.status).toBe("ready");
      expect(commits).toEqual([FAKE_HEAD]);
    });

    it("holds up neither the list, which shows the task at once, nor another worktree of the repo", async () => {
      const held = Promise.withResolvers<GitFetchOutcome>();
      const fetch = vi
        .spyOn(bed.git, "fetch")
        .mockReturnValueOnce(held.promise);
      const slow = create();
      await vi.waitFor(() => {
        expect(fetch).toHaveBeenCalledOnce();
      });

      const other = await bed.commands.execute(
        new CreateTaskCommand({
          startRef: "refs/heads/main",
          inputs: null,
          labels: [],
          withoutTools: [],
          askToolsOf: [],
          stepsAgent: null,
          from: "base",
          orgId: null,
          id: OTHER_ID,
          prompt: PROMPT,
          repoId,
          session: firstSessionOf(OTHER_ID),
        }),
      );

      expect(other.worktree.status).toBe("ready");
      const { tasks } = await bed.queries.execute(new ListTasksQuery());
      expect(tasks.find(({ id }) => id === TASK_ID)?.worktree.status).toBe(
        "creating",
      );
      held.resolve("done");
      await expect(slow).resolves.toMatchObject({
        worktree: { status: "ready" },
      });
    });
  });

  it("writes the prompt as it is in task.md, in the task folder, and hides that folder from git", async () => {
    await create();

    const tasks = `${WORKTREES}/rate-limit-the-public-api/.verdikt/tasks`;
    expect(
      bed.disk.files.get(`${tasks}/rate-limit-the-public-api/task.md`),
    ).toBe(PROMPT);
    expect(bed.disk.files.get(`${tasks}/.gitignore`)).toBe("*\n");
  });

  it("announces the ready worktree once, with the task, the repo's root and the worktree's path", async () => {
    await create();

    expect(ready).toEqual([
      new WorktreeReadyEvent(
        TASK_ID,
        ROOT,
        `${WORKTREES}/rate-limit-the-public-api`,
      ),
    ]);
  });

  it("keeps the task before git is called", async () => {
    const db = bed.module.get<symbol, TaskDb>(TASK_DB);
    const seen: string[][] = [];
    vi.spyOn(bed.git, "worktrees").mockImplementation(async () => {
      const rows = await db.selectFrom("task").select("title").execute();
      seen.push(rows.map((row) => row.title));
      return [];
    });

    await create();

    expect(seen).toEqual([["Rate limit the public API"]]);
  });

  it("puts a new task at the top, and names its branch apart from one taken", async () => {
    await create(TASK_ID, "Fix the login");
    const second = await create(OTHER_ID, "Fix the login");

    expect(second.branch).toBe("ada/fix-the-login-2");
    const { tasks } = await bed.queries.execute(new ListTasksQuery());
    expect(tasks.map((task) => task.id)).toEqual([OTHER_ID, TASK_ID]);
  });

  it("mints the local identity once, and writes every task under it", async () => {
    await create();
    await create(OTHER_ID, "Another");

    const identity = await bed.module
      .get(PreferenceService)
      .get("localIdentity");
    const rows = await bed.module
      .get<symbol, TaskDb>(TASK_DB)
      .selectFrom("task")
      .select(["org_id", "owner"])
      .execute();
    expect(identity).not.toBeNull();
    expect(rows).toEqual([
      { org_id: identity?.orgId, owner: identity?.owner },
      { org_id: identity?.orgId, owner: identity?.owner },
    ]);
  });

  it("writes a task under the identity of the organisation it belongs to", async () => {
    const organisation = {
      orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
      owner: "0193f5a0-7c1e-7a00-8000-000000000002",
    };
    await bed.module.get(PreferenceService).attachOrganisation(organisation);

    await bed.commands.execute(
      new CreateTaskCommand({
        labels: [],
        withoutTools: [],
        askToolsOf: [],
        stepsAgent: null,
        startRef: null,
        inputs: null,
        from: "base",
        orgId: organisation.orgId,
        id: TASK_ID,
        prompt: PROMPT,
        repoId,
        session: firstSessionOf(TASK_ID),
      }),
    );

    const rows = await bed.module
      .get<symbol, TaskDb>(TASK_DB)
      .selectFrom("task")
      .select(["org_id", "owner"])
      .execute();
    expect(rows).toEqual([
      { org_id: organisation.orgId, owner: organisation.owner },
    ]);
  });

  it("keeps the task in Personal when its organisation is left while its session starts", async () => {
    const orgId = "0193f5a0-7c1e-7a00-8000-000000000001";
    await bed.module.get(PreferenceService).attachOrganisation({
      orgId,
      owner: "0193f5a0-7c1e-7a00-8000-000000000002",
    });
    leaveWhileSessionStarts(bed.module, orgId);

    await bed.commands.execute(
      new CreateTaskCommand({
        labels: [],
        withoutTools: [],
        askToolsOf: [],
        stepsAgent: null,
        startRef: null,
        inputs: null,
        from: "base",
        orgId,
        id: TASK_ID,
        prompt: PROMPT,
        repoId,
        session: firstSessionOf(TASK_ID),
      }),
    );

    const owner = await bed.module.get(TaskService).ownerOf(TASK_ID);
    expect(owner).not.toBeNull();
    expect(owner?.orgId).not.toBe(orgId);
  });

  it("lists the task as having its worktree made while git works", async () => {
    const listed = Promise.withResolvers<[]>();
    vi.spyOn(bed.git, "worktrees").mockReturnValueOnce(listed.promise);

    const creating = create();
    await vi.waitFor(async () => {
      const { tasks } = await bed.queries.execute(new ListTasksQuery());
      expect(tasks[0]?.worktree).toEqual({
        kind: "worktree",
        status: "creating",
        path: null,
        failure: null,
      });
    });
    listed.resolve([]);

    await expect(creating).resolves.toHaveProperty("worktree.status", "ready");
  });

  it("lets go of the worktree it was about to make when the task cannot be kept", async () => {
    const tasks = bed.module.get<symbol, TaskRepositoryPort>(TASK_REPOSITORY);
    vi.spyOn(tasks, "save").mockRejectedValueOnce(new Error("disk full"));

    await expect(create()).rejects.toThrow("disk full");

    const states = await bed.module.get(WorktreeService).forTasks([TASK_ID]);
    expect(states.get(TASK_ID)?.status).toBe("failed");
    expect(bed.git.worktreesOf(ROOT)).toEqual([]);
  });

  it("keeps the task and its branch when the branch cannot be saved, and logs it", async () => {
    const tasks = bed.module.get<symbol, TaskRepositoryPort>(TASK_REPOSITORY);
    const save = tasks.save.bind(tasks);
    vi.spyOn(tasks, "save")
      .mockImplementationOnce(save)
      .mockRejectedValueOnce(new Error("disk full"));

    const task = await create();

    expect(task.branch).toBe("ada/rate-limit-the-public-api");
    const { tasks: listed } = await bed.queries.execute(new ListTasksQuery());
    expect(listed.map(({ id, branch }) => ({ id, branch }))).toEqual([
      { id: TASK_ID, branch: "ada/rate-limit-the-public-api" },
    ]);
    expect(bed.logger.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          message: "the branch of a new task could not be kept",
        }),
      ]),
    );
  });

  it("asks for the labels it was given only once the task is saved", async () => {
    const asked = labelsAsked();
    const tasks = bed.module.get<symbol, TaskRepositoryPort>(TASK_REPOSITORY);
    const save = tasks.save.bind(tasks);
    const before: number[] = [];
    vi.spyOn(tasks, "save").mockImplementation(async (task) => {
      before.push(asked.length);
      await save(task);
    });

    await createLabelled({ key: "Client", value: " Acme " });

    expect(before[0]).toBe(0);
    expect(asked).toEqual([
      new TaskLabelsAskedEvent({
        taskId: TASK_ID,
        labels: [{ key: "client", value: "Acme" }],
        flow: null,
      }),
    ]);
  });

  it("asks for no label when the task has none, or cannot be saved", async () => {
    const asked = labelsAsked();
    const tasks = bed.module.get<symbol, TaskRepositoryPort>(TASK_REPOSITORY);
    vi.spyOn(tasks, "save").mockRejectedValueOnce(new Error("disk full"));
    await expect(
      createLabelled({ key: "client", value: "Acme" }),
    ).rejects.toThrow("disk full");

    await create(OTHER_ID);

    expect(asked).toEqual([]);
  });

  it("refuses to start on a label that cannot be written, before writing anything", async () => {
    await expect(
      createLabelled({ key: "9 lives", value: null }),
    ).rejects.toMatchObject({ code: "LABEL.REFUSED" });
    await expect(bed.queries.execute(new ListTasksQuery())).resolves.toEqual({
      tasks: [],
      flowConversations: [],
      toolConversations: [],
    });
  });

  it("refuses a repo that is gone, before writing anything", async () => {
    await expect(
      bed.commands.execute(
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
          prompt: PROMPT,
          repoId: "0190a3c2-7b1e-7c00-8000-0000000000ff",
          session: firstSessionOf(TASK_ID),
        }),
      ),
    ).rejects.toBeInstanceOf(RepoGoneException);
    await expect(bed.queries.execute(new ListTasksQuery())).resolves.toEqual({
      tasks: [],
      flowConversations: [],
      toolConversations: [],
    });
  });

  it("refuses a task id already taken", async () => {
    await create();

    await expect(create()).rejects.toBeInstanceOf(ArgumentInvalidException);
  });

  async function archive(id: string): Promise<void> {
    const tasks = bed.module.get<symbol, TaskRepositoryPort>(TASK_REPOSITORY);
    const task = await tasks.getById(id);
    task?.archive({ documents: null }, bed.clock.now());
    if (task !== null) await tasks.save(task);
  }

  it("refuses a task id an archived task holds, and leaves that task archived", async () => {
    await create();
    await archive(TASK_ID);

    await expect(
      bed.commands.execute(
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
          prompt: "Another",
          repoId,
          session: firstSessionOf(OTHER_ID),
        }),
      ),
    ).rejects.toThrow("a task already has this id");
    const tasks = bed.module.get<symbol, TaskRepositoryPort>(TASK_REPOSITORY);
    expect((await tasks.getById(TASK_ID))?.isArchived()).toBe(true);
  });

  it("places a new task above the live tasks only", async () => {
    await create();
    await archive(TASK_ID);

    await create(OTHER_ID, "Another");

    const tasks = bed.module.get<symbol, TaskRepositoryPort>(TASK_REPOSITORY);
    expect((await tasks.getById(OTHER_ID))?.position).toBe(0);
  });

  describe("when the worktree cannot be made", () => {
    it("keeps the task, with the repo gone", async () => {
      bed.git.removeRepository(ROOT);

      await expect(failedWith()).resolves.toEqual({
        kind: "worktree",
        status: "failed",
        path: null,
        failure: "repo-missing",
      });
    });

    it("keeps the task, with no base to branch off", async () => {
      bed.git.addRepository({ root: ROOT, current: null, branches: [] });

      await expect(failedWith()).resolves.toHaveProperty(
        "failure",
        "base-missing",
      );
    });

    it("keeps the task, with the path taken", async () => {
      bed.git.takenPaths.add(`${WORKTREES}/rate-limit-the-public-api`);

      await expect(failedWith()).resolves.toHaveProperty(
        "failure",
        "path-taken",
      );
    });

    it("keeps the task, with every branch name blocked", async () => {
      bed.git.addRepository({
        root: ROOT,
        userName: "Ada",
        current: "ada",
        branches: ["ada"],
      });

      await expect(failedWith()).resolves.toHaveProperty(
        "failure",
        "branch-unavailable",
      );
    });

    it("keeps the task, when git took too long", async () => {
      vi.spyOn(bed.git, "addWorktree").mockResolvedValue("timed-out");

      await expect(failedWith()).resolves.toHaveProperty(
        "failure",
        "timed-out",
      );
    });

    it("keeps the task, when git is missing", async () => {
      vi.spyOn(bed.git, "worktrees").mockRejectedValue(
        new GitMissingException("no git on the PATH"),
      );

      await expect(failedWith()).resolves.toHaveProperty(
        "failure",
        "git-missing",
      );
    });

    it("keeps the task, when git is too old", async () => {
      vi.spyOn(bed.git, "worktrees").mockRejectedValue(
        new GitTooOldException("git version 2.30.1"),
      );

      await expect(failedWith()).resolves.toHaveProperty(
        "failure",
        "git-too-old",
      );
    });

    it("keeps the task, when git fails in a way it cannot name, and logs it", async () => {
      vi.spyOn(bed.git, "addWorktree").mockRejectedValue(new Error("boom"));

      await expect(failedWith()).resolves.toHaveProperty("failure", "unknown");
      expect(bed.logger.entries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message: "git failed while creating a worktree",
          }),
        ]),
      );
    });

    it("keeps the task, when the worktree cannot be written down", async () => {
      const worktrees = bed.worktreeRows;
      vi.spyOn(worktrees, "save").mockRejectedValue(new Error("disk full"));

      await expect(failedWith()).resolves.toEqual({
        kind: "worktree",
        status: "failed",
        path: null,
        failure: "unknown",
      });
    });

    it("keeps the task, failed rather than made forever, when the made worktree cannot be written down", async () => {
      const worktrees = bed.worktreeRows;
      const save = worktrees.save.bind(worktrees);
      vi.spyOn(worktrees, "save")
        .mockImplementationOnce(save)
        .mockRejectedValueOnce(new Error("disk full"));

      await expect(failedWith()).resolves.toHaveProperty("failure", "unknown");
      const { tasks } = await bed.queries.execute(new ListTasksQuery());
      expect(tasks[0]?.worktree).toEqual({
        kind: "worktree",
        status: "failed",
        path: null,
        failure: "unknown",
      });
    });

    it("keeps the task, when task.md cannot be written", async () => {
      bed.disk.failWrites = true;

      await expect(failedWith()).resolves.toHaveProperty("failure", "unknown");
    });
  });
});
