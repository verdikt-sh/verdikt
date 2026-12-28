import { ofType } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { RetryWorktreeCommand } from "@repo/core/modules/task/commands/retry-worktree/retry-worktree.command";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import { WorktreeReadyEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-ready.event";
import { archiveTask } from "@repo/core/test-utils/archive-testing";
import {
  bootTaskCreation,
  firstSessionOf,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ROOT = "/code/platform";
const PATH = "/fake/home/Verdikt/worktrees/platform/fix-the-login";
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";

describe("RetryWorktreeCommandHandler", () => {
  let bed: TaskCreationBed;
  let ready: string[];

  beforeEach(async () => {
    bed = await bootTaskCreation();
    const repo = await bed.addRepo({ root: ROOT, userName: "Ada Lovelace" });
    ready = [];
    bed.events.pipe(ofType(WorktreeReadyEvent)).subscribe(({ taskId }) => {
      ready.push(taskId);
    });
    vi.spyOn(bed.git, "addWorktree").mockResolvedValueOnce("timed-out");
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
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function retry(taskId = TASK_ID) {
    return bed.commands.execute(new RetryWorktreeCommand({ taskId }));
  }

  async function loseRow(): Promise<void> {
    const row = await bed.worktreeRows.getById(TASK_ID);
    if (row === null) {
      throw new Error("the failed worktree was not written down");
    }
    await bed.worktreeRows.delete(row);
  }

  async function listed() {
    const { tasks } = await bed.queries.execute(new ListTasksQuery());
    return tasks.map(({ id, branch, worktree }) => ({ id, branch, worktree }));
  }

  const MADE = {
    id: TASK_ID,
    branch: "ada/fix-the-login",
    worktree: { kind: "worktree", status: "ready", path: PATH, failure: null },
  };

  it("makes the worktree of a task whose first try failed, under the name it was to have", async () => {
    await expect(listed()).resolves.toMatchObject([
      { branch: null, worktree: { status: "failed", failure: "timed-out" } },
    ]);

    await retry();

    await expect(listed()).resolves.toEqual([MADE]);
    expect(ready).toEqual([TASK_ID]);
  });

  it("fetches the remote of the branch the task started from, before it makes the worktree again", async () => {
    const root = "/code/widget";
    const repo = await bed.addRepo({
      root,
      remotes: { origin: ["main", "next"] },
    });
    const taskId = "0190a3c2-7b1e-7c00-8000-000000000002";
    const add = vi.spyOn(bed.git, "addWorktree");
    add.mockResolvedValueOnce("timed-out");
    await bed.commands.execute(
      new CreateTaskCommand({
        inputs: null,
        labels: [],
        withoutTools: [],
        askToolsOf: [],
        stepsAgent: null,
        from: "base",
        orgId: null,
        id: taskId,
        prompt: "Fix the login",
        repoId: repo.id,
        startRef: "refs/remotes/origin/next",
        session: firstSessionOf(taskId),
      }),
    );
    add.mockClear();
    const fetch = vi.spyOn(bed.git, "fetch");

    await retry(taskId);

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ root, remote: "origin" }),
    );
    expect(fetch).toHaveBeenCalledBefore(add);
  });

  it("starts again from the branch the task started from, whatever the repo starts from now", async () => {
    const startRef = "refs/heads/feat/login";
    const repo = await bed.addRepo({
      root: "/code/widget",
      branches: ["main", "feat/login"],
    });
    const taskId = "0190a3c2-7b1e-7c00-8000-000000000002";
    const add = vi.spyOn(bed.git, "addWorktree");
    add.mockResolvedValueOnce("timed-out");
    await bed.commands.execute(
      new CreateTaskCommand({
        labels: [],
        withoutTools: [],
        askToolsOf: [],
        stepsAgent: null,
        inputs: null,
        from: "base",
        orgId: null,
        id: taskId,
        prompt: "Fix the login",
        repoId: repo.id,
        startRef,
        session: firstSessionOf(taskId),
      }),
    );

    await retry(taskId);

    expect(add.mock.calls.map(([{ base }]) => base).slice(-2)).toEqual([
      startRef,
      startRef,
    ]);
  });

  it("starts from the base ref once the branch the task started from is gone", async () => {
    const startRef = "refs/heads/feat/login";
    const root = "/code/widget";
    const repo = await bed.addRepo({ root, branches: ["main", "feat/login"] });
    const taskId = "0190a3c2-7b1e-7c00-8000-000000000003";
    const add = vi.spyOn(bed.git, "addWorktree");
    add.mockResolvedValueOnce("timed-out");
    await bed.commands.execute(
      new CreateTaskCommand({
        labels: [],
        withoutTools: [],
        askToolsOf: [],
        stepsAgent: null,
        inputs: null,
        from: "base",
        orgId: null,
        id: taskId,
        prompt: "Fix the login",
        repoId: repo.id,
        startRef,
        session: firstSessionOf(taskId),
      }),
    );
    vi.spyOn(bed.git, "refAt").mockResolvedValue(null);

    await retry(taskId);

    expect(add.mock.calls.at(-1)?.[0].base).not.toBe(startRef);
    await expect(listed()).resolves.toContainEqual(
      expect.objectContaining({
        id: taskId,
        worktree: expect.objectContaining({ status: "ready" }),
      }),
    );
  });

  it("makes it once for two tries at the same time, and shows it being made meanwhile", async () => {
    const reading = Promise.withResolvers<[]>();
    vi.spyOn(bed.git, "worktrees").mockReturnValueOnce(reading.promise);
    const both = Promise.all([retry(), retry()]);

    await vi.waitFor(async () => {
      await expect(listed()).resolves.toMatchObject([
        { worktree: { status: "creating", failure: null } },
      ]);
    });
    reading.resolve([]);
    await both;

    expect(bed.git.worktreesOf(ROOT)).toHaveLength(1);
    expect(ready).toEqual([TASK_ID]);
  });

  it("shows the worktree being made as soon as the retry is asked", async () => {
    const asked = retry();

    await expect(listed()).resolves.toMatchObject([
      { worktree: { status: "creating", failure: null } },
    ]);
    await asked;
  });

  it("refuses a task whose worktree was never written down, and says it was never made", async () => {
    await loseRow();

    await expect(retry()).rejects.toBeInstanceOf(ArgumentInvalidException);

    await expect(listed()).resolves.toMatchObject([
      { worktree: { status: "failed", failure: "never-made" } },
    ]);
    expect(bed.git.worktreesOf(ROOT)).toEqual([]);
  });

  it("refuses an archived task, and makes nothing for it", async () => {
    await archiveTask(bed.module, { taskId: TASK_ID, at: bed.clock.now() });

    await expect(retry()).rejects.toBeInstanceOf(ArgumentInvalidException);

    expect(bed.git.worktreesOf(ROOT)).toEqual([]);
    expect(ready).toEqual([]);
  });

  it("removes first the folder the failed try of this task left, known by its lock", async () => {
    await bed.git.addWorktree({
      git: "",
      root: ROOT,
      path: PATH,
      branch: "ada/left",
      base: "HEAD",
      lockReason: `verdikt:${TASK_ID}`,
      create: true,
      force: false,
    });

    await retry();

    expect(bed.git.worktreesOf(ROOT)).toMatchObject([
      { path: PATH, branch: "ada/fix-the-login" },
    ]);
  });

  it("leaves a folder at that place another holds, and makes the worktree beside it", async () => {
    await bed.git.addWorktree({
      git: "",
      root: ROOT,
      path: PATH,
      branch: "ada/other",
      base: "HEAD",
      lockReason: "someone else",
      create: true,
      force: false,
    });

    await retry();

    expect(bed.git.worktreesOf(ROOT).map(({ path }) => path)).toEqual([
      PATH,
      `${PATH}-2`,
    ]);
  });

  it("leaves a worktree that is ready as it is", async () => {
    await retry();

    await retry();

    await expect(listed()).resolves.toEqual([MADE]);
    expect(ready).toEqual([TASK_ID]);
  });

  it("refuses a task the table does not have", async () => {
    await expect(
      retry("0190a3c2-7b1e-7c00-8000-0000000000ff"),
    ).rejects.toBeInstanceOf(ArgumentInvalidException);
  });
});
