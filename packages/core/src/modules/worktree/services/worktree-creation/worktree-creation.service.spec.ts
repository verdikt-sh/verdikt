import { WorktreeReadyEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-ready.event";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootTaskCreation,
  FAKE_GIT,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const ROOT = "/code/platform";
const WORKTREES = "/fake/home/Verdikt/worktrees/platform";

function taskIdOf(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-00000000000${String(index)}`;
}

function create(
  bed: TaskCreationBed,
  {
    repoId,
    index = 1,
    startRef = null,
  }: { repoId: string; index?: number; startRef?: string | null },
) {
  return bed.module.get(WorktreeService).create(
    {
      taskId: taskIdOf(index),
      repoId,
      repoRoot: ROOT,
      repoName: "platform",
      title: "Fix the login",
      prompt: "Fix the login",
      startRef,
    },
    () => Promise.resolve(),
  );
}

describe("the creation of a worktree", () => {
  let bed: TaskCreationBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function booted(current: string | null = "main"): Promise<string> {
    bed = await bootTaskCreation();
    bed.git.addRepository({ root: ROOT, userName: "Ada Lovelace", current });
    return bed.seedRepo(ROOT);
  }

  it("says the repo is missing when git cannot list its worktrees nor find it", async () => {
    const repoId = await booted();
    bed.git.removeRepository(ROOT);

    await expect(create(bed, { repoId })).resolves.toMatchObject({
      status: "failed",
      failure: "repo-missing",
    });
  });

  it.each([
    { version: null, failure: "git-missing" },
    { version: "git version 2.37.9", failure: "git-too-old" },
  ])("says $failure when git prints $version", async ({ version, failure }) => {
    const repoId = await booted();
    bed.git.executables.set(FAKE_GIT, version);

    await expect(create(bed, { repoId })).resolves.toMatchObject({
      status: "failed",
      failure,
    });
  });

  it("starts from HEAD, and never forces, in a repo with no branch to name", async () => {
    const repoId = await booted();
    vi.spyOn(bed.git, "defaultBase").mockResolvedValue(null);
    const add = vi.spyOn(bed.git, "addWorktree");

    await create(bed, { repoId });

    expect(add).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ base: "HEAD", create: true, force: false }),
    );
  });

  it("starts from the branch asked for, and keeps it with the task", async () => {
    const startRef = "refs/remotes/origin/feat/login";
    bed = await bootTaskCreation();
    bed.git.addRepository({
      root: ROOT,
      userName: "Ada Lovelace",
      remotes: { origin: ["main", "feat/login"] },
    });
    const repoId = await bed.seedRepo(ROOT);
    const add = vi.spyOn(bed.git, "addWorktree");

    await create(bed, { repoId, startRef });

    expect(add).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ base: startRef }),
    );
    await expect(
      bed.module.get(WorktreeService).startOf(taskIdOf(1)),
    ).resolves.toMatchObject({ repoId, startRef });
  });

  it("says the base is missing when the branch asked for is gone", async () => {
    const repoId = await booted();

    await expect(
      create(bed, { repoId, startRef: "refs/heads/gone" }),
    ).resolves.toMatchObject({ status: "failed", failure: "base-missing" });
  });

  it("fails, and leaves no worktree behind, when the repo commits its task folder as a symbolic link", async () => {
    const repoId = await booted();
    bed.disk.link(`${WORKTREES}/fix-the-login/.verdikt/tasks`, "/code/other");

    await expect(create(bed, { repoId })).resolves.toMatchObject({
      status: "failed",
      failure: "unknown",
    });

    expect(bed.git.worktreesOf(ROOT)).toEqual([]);
    expect([...bed.disk.files.keys()]).toEqual([]);
    await expect(bed.worktreeRows.getById(taskIdOf(1))).resolves.toMatchObject({
      status: "failed",
      failure: "unknown",
    });
  });

  it("announces a worktree once it is ready, and never one that failed", async () => {
    const repoId = await booted();
    const publish = vi.spyOn(bed.events, "publish");
    vi.spyOn(bed.disk, "writeTaskFile").mockRejectedValueOnce(
      new Error("no space left"),
    );
    await create(bed, { repoId });
    await create(bed, { repoId, index: 2 });

    const announced = publish.mock.calls
      .map(([event]) => event)
      .filter((event) => event instanceof WorktreeReadyEvent);

    expect(announced).toEqual([
      new WorktreeReadyEvent(taskIdOf(2), ROOT, `${WORKTREES}/fix-the-login-2`),
    ]);
  });
});

describe("a host that stops while it makes a worktree", () => {
  it.each([
    { stop: "before git adds it", stopsIn: "addWorktree", added: false },
    { stop: "once git added it", stopsIn: "addWorktree", added: true },
    {
      stop: "once the initial prompt is written",
      stopsIn: "writeTaskFile",
      added: true,
    },
  ] as const)(
    "$stop finds it interrupted at the next start, and deletes nothing of it",
    async ({ stopsIn, added }) => {
      const bed = await bootTaskCreation();
      const { git, disk } = bed;
      git.addRepository({ root: ROOT, userName: "Ada Lovelace" });
      const repoId = await bed.seedRepo(ROOT);
      const reached = Promise.withResolvers<undefined>();
      const never = new Promise<never>(() => undefined);
      const add = git.addWorktree.bind(git);
      const write = disk.writeTaskFile.bind(disk);
      if (stopsIn === "addWorktree") {
        vi.spyOn(git, "addWorktree").mockImplementationOnce(async (input) => {
          if (added) await add(input);
          reached.resolve(undefined);
          return never;
        });
      } else {
        vi.spyOn(disk, "writeTaskFile").mockImplementationOnce(
          async (input) => {
            await write(input);
            reached.resolve(undefined);
            return never;
          },
        );
      }
      void create(bed, { repoId });
      await reached.promise;
      const service = bed.module.get(WorktreeService);
      const held = git.worktreesOf(ROOT);
      const files = new Map(disk.files);

      await service.onApplicationBootstrap();

      await expect(
        bed.worktreeRows.getById(taskIdOf(1)),
      ).resolves.toMatchObject({ status: "failed", failure: "interrupted" });
      await expect(
        service.remove({
          taskId: taskIdOf(1),
          repoRoot: ROOT,
          discardUncommitted: true,
        }),
      ).resolves.toMatchObject({ stopped: "no-worktree" });
      expect(held).toHaveLength(added ? 1 : 0);
      expect(git.worktreesOf(ROOT)).toEqual(held);
      expect(disk.files).toEqual(files);
      await bed.module.close();
    },
  );
});
