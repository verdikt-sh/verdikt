import { spawnSync } from "node:child_process";
import {
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { GitService } from "@repo/core/modules/git/git.service";
import { WorktreeAggregate } from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import { WorktreeLineService } from "@repo/core/modules/worktree/services/worktree-line/worktree-line.service";
import {
  WorktreeService,
  type WorktreeView,
} from "@repo/core/modules/worktree/worktree.service";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import {
  bootTaskCreation,
  realGitAndDisk,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const ROOT = "/code/platform";
const WORKTREES = "/fake/home/Verdikt/worktrees/platform";
const PATH = `${WORKTREES}/fix-the-login`;
const TITLE = "Fix the login";

function taskIdOf(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-0000000000${String(index).padStart(2, "0")}`;
}

function kept(): Promise<void> {
  return Promise.resolve();
}

function tasksOf(
  bed: TaskCreationBed,
  { repoId, root, top = root }: { repoId: string; root: string; top?: string },
) {
  const service = bed.module.get(WorktreeService);
  return {
    create: (index: number, title = TITLE): Promise<WorktreeView> =>
      service.create(
        {
          taskId: taskIdOf(index),
          repoId,
          repoRoot: root,
          repoName: basename(top),
          title,
          prompt: title,
        },
        kept,
      ),
    remove: (index: number) =>
      service.remove({
        taskId: taskIdOf(index),
        repoRoot: root,
        discardUncommitted: true,
      }),
    recreate: (index: number) =>
      service.recreate({
        taskId: taskIdOf(index),
        repoRoot: root,
        branch: "kept",
      }),
  };
}

describe("WorktreeLineService", () => {
  let bed: TaskCreationBed;
  let tasks: ReturnType<typeof tasksOf>;

  afterEach(async () => {
    await bed.module.close();
  });

  async function boot(): Promise<void> {
    bed = await bootTaskCreation();
    const { id } = await bed.addRepo({ root: ROOT, userName: "Ada Lovelace" });
    tasks = tasksOf(bed, { repoId: id, root: ROOT });
  }

  function heldRemoval() {
    const gate = Promise.withResolvers<void>();
    const remover = vi
      .spyOn(bed.git, "removeWorktree")
      .mockImplementationOnce(async (input) => {
        await gate.promise;
        bed.disk.dropFolder(input.path);
        return bed.git.removeWorktree(input);
      });
    const started = () =>
      vi.waitFor(() => {
        expect(remover).toHaveBeenCalledTimes(1);
      });
    return { gate, started };
  }

  it("makes a worktree while git still deletes another of the same repo, never under its name", async () => {
    await boot();
    await tasks.create(1);
    const { gate, started } = heldRemoval();
    const order: string[] = [];

    const removal = tasks.remove(1).then((removed) => {
      order.push("removed");
      return removed;
    });
    await started();
    const creation = tasks.create(2).then((view) => {
      order.push(view.status);
      return view;
    });
    await vi.waitFor(() => {
      expect(order).toEqual(["ready"]);
    });
    gate.resolve();

    await expect(removal).resolves.toMatchObject({ git: "unregistered" });
    await expect(creation).resolves.toMatchObject({
      path: `${PATH}-2`,
      branch: "ada/fix-the-login-2",
    });
    expect(bed.git.worktreesOf(ROOT)).toEqual([
      expect.objectContaining({ path: `${PATH}-2` }),
    ]);
  });

  it("never gives a task the folder being deleted, even its own whose row is gone", async () => {
    await boot();
    await tasks.create(1);
    const { gate, started } = heldRemoval();
    const removal = tasks.remove(1);
    await started();
    const row = await bed.worktreeRows.getById(taskIdOf(1));
    if (row === null) {
      throw new Error("the worktree was not written down");
    }
    await bed.worktreeRows.delete(row);
    bed.disk.dropFolder(PATH);
    vi.spyOn(bed.git, "worktrees").mockResolvedValueOnce([]);

    await expect(tasks.create(1)).resolves.toMatchObject({
      path: `${PATH}-2`,
    });
    gate.resolve();
    await removal;
  });

  it("brings back another task while git still deletes one of the same repo", async () => {
    await boot();
    await tasks.create(1);
    await tasks.create(2, "Other");
    await tasks.remove(2);
    bed.disk.dropFolder(`${WORKTREES}/other`);
    const { gate, started } = heldRemoval();
    const order: string[] = [];

    const removal = tasks.remove(1).then(() => order.push("removed"));
    await started();
    const recreation = tasks.recreate(2).then(({ kind }) => order.push(kind));
    await vi.waitFor(() => {
      expect(order).toEqual(["recreated"]);
    });
    gate.resolve();

    await Promise.all([removal, recreation]);
    expect(order).toEqual(["recreated", "removed"]);
  });

  it("waits for the removal of a worktree that holds the branch a task comes back on", async () => {
    await boot();
    await tasks.create(1);
    bed.git.switchTo(PATH, "ada/shared");
    await tasks.remove(1);
    bed.disk.dropFolder(PATH);
    await tasks.create(2, "Other");
    bed.git.switchTo(`${WORKTREES}/other`, "ada/shared");
    const { gate, started } = heldRemoval();
    const listed = vi.spyOn(bed.git, "worktrees");

    const removal = tasks.remove(2);
    await started();
    const reads = listed.mock.calls.length;
    const recreation = tasks.recreate(1);
    await vi.waitFor(() => {
      expect(listed.mock.calls.length).toBeGreaterThan(reads);
    });
    gate.resolve();

    await removal;
    await expect(recreation).resolves.toMatchObject({ kind: "recreated" });
  });

  it.each(["timed-out", "failed"] as const)(
    "locks a worktree again whose removal %s, and leaves alone the one made meanwhile",
    async (end) => {
      await boot();
      await tasks.create(1);
      const gate = Promise.withResolvers<typeof end>();
      const remover = vi
        .spyOn(bed.git, "removeWorktree")
        .mockReturnValueOnce(gate.promise);

      const removal = tasks.remove(1);
      await vi.waitFor(() => {
        expect(remover).toHaveBeenCalledTimes(1);
      });
      const creation = tasks.create(2);
      await vi.waitFor(() => {
        expect(bed.git.worktreesOf(ROOT)).toHaveLength(2);
      });
      gate.resolve(end);

      await expect(removal).resolves.toMatchObject({ git: "registered" });
      await expect(creation).resolves.toMatchObject({ status: "ready" });
      expect(
        bed.git
          .worktreesOf(ROOT)
          .map(({ path, lockReason }) => [path, lockReason]),
      ).toEqual([
        [PATH, `verdikt:${taskIdOf(1)}`],
        [`${PATH}-2`, `verdikt:${taskIdOf(2)}`],
      ]);
    },
  );

  it("holds what comes for a worktree still being made until it is made", async () => {
    await boot();
    const gate = Promise.withResolvers<null>();
    vi.spyOn(bed.git, "addWorktree").mockReturnValueOnce(gate.promise);
    const line = bed.module.get(WorktreeLineService);

    const creation = tasks.create(1);
    await vi.waitFor(() => {
      expect(line.busyPaths()).toEqual([PATH]);
    });
    const status = line.at(PATH, async () => {
      const row = await bed.worktreeRows.getById(taskIdOf(1));
      return row?.status;
    });
    gate.resolve(null);

    await expect(status).resolves.toBe("ready");
    await creation;
  });

  it("follows a worktree whose path changed while its work waited", async () => {
    await boot();
    await tasks.create(1);
    const line = bed.module.get(WorktreeLineService);
    const gate = Promise.withResolvers<void>();
    const held = line.at(PATH, () => gate.promise);
    const reads = vi.spyOn(bed.worktreeRows, "getById");

    const work = line.onWorktree(taskIdOf(1), (worktree) =>
      Promise.resolve([worktree?.path, line.busyPaths()]),
    );
    await vi.waitFor(() => {
      expect(reads).toHaveBeenCalledTimes(1);
    });
    await reads.mock.results[0]?.value;
    const moved = WorktreeAggregate.start({
      taskId: taskIdOf(1),
      repoId: (await bed.worktreeRows.getById(taskIdOf(1)))?.repoId ?? "",
      path: `${PATH}-moved`,
      branch: "ada/moved",
      at: new Date(),
    });
    moved.ready(new Date());
    await bed.worktreeRows.save(moved);
    gate.resolve();
    await held;

    await expect(work).resolves.toEqual([`${PATH}-moved`, [`${PATH}-moved`]]);
  });
});

const SETUP_ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: process.env.HOME ?? tmpdir(),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, {
    cwd,
    env: SETUP_ENV,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  }
  return result.stdout;
}

async function pathOf(view: Promise<WorktreeView>): Promise<string> {
  const { path, status } = await view;
  expect(status).toBe("ready");
  return path ?? "";
}

describe("WorktreeLineService on this device's git and disk", () => {
  let processes: RealProcessBed;
  let bed: TaskCreationBed;
  let top: string;
  let root: string;
  let tasks: ReturnType<typeof tasksOf>;

  afterEach(async () => {
    await bed.module.close();
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  async function boot(): Promise<void> {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-line-")));
    root = join(top, "platform");
    git(top, "init", "--quiet", "--initial-branch=main", root);
    git(root, "config", "user.name", "Ada Lovelace");
    await writeFile(join(root, "file.txt"), "content\n");
    git(root, "add", "file.txt");
    git(root, "commit", "--quiet", "-m", "first");
    processes = await bootRealProcessService();
    bed = await bootTaskCreation({
      overrides: realGitAndDisk({
        processes: processes.service,
        path: SETUP_ENV.PATH,
        keptDocuments: join(top, "archived-documents"),
      }),
    });
    tasks = tasksOf(bed, { repoId: await bed.seedRepo(root), root, top });
  }

  it("leaves a worktree whole that is made under the title of the one git deletes", async () => {
    await boot();
    const old = await pathOf(tasks.create(1));
    const service = bed.module.get(GitService);
    const gate = Promise.withResolvers<void>();
    const removeWorktree = service.removeWorktree.bind(service);
    const remover = vi
      .spyOn(service, "removeWorktree")
      .mockImplementationOnce(async (input) => {
        await gate.promise;
        return removeWorktree(input);
      });

    const removal = tasks.remove(1);
    await vi.waitFor(() => {
      expect(remover).toHaveBeenCalledTimes(1);
    });
    const next = await pathOf(tasks.create(2));
    gate.resolve();

    await expect(removal).resolves.toEqual({
      git: "unregistered",
      disk: "gone",
      stopped: null,
    });
    expect(basename(next)).toBe(`${basename(old)}-2`);
    await expect(readFile(join(next, "file.txt"), "utf8")).resolves.toBe(
      "content\n",
    );
    expect(git(next, "status", "--porcelain")).toBe("");
  });

  it("leaves alone, when it ends a deletion cut in the middle, the worktree made since", async () => {
    await boot();
    const old = await pathOf(tasks.create(1));
    vi.spyOn(
      bed.module.get(GitService),
      "removeWorktree",
    ).mockImplementationOnce(async ({ path }) => {
      await rm(join(path, "file.txt"));
      return "failed";
    });

    await expect(tasks.remove(1)).resolves.toMatchObject({ disk: "present" });
    const next = await pathOf(tasks.create(2));
    await expect(tasks.remove(1)).resolves.toMatchObject({ disk: "gone" });

    expect(basename(next)).toBe(`${basename(old)}-2`);
    expect(git(next, "status", "--porcelain")).toBe("");
  });

  it("keeps every worktree whole when many leave, come and come back at once", async () => {
    await boot();
    for (const index of [1, 2, 3, 4]) {
      await pathOf(tasks.create(index));
    }
    await tasks.remove(1);
    await tasks.remove(2);

    const [removals, recreations, creations] = await Promise.all([
      Promise.all([tasks.remove(3), tasks.remove(4)]),
      Promise.all([1, 2, 3].map((index) => tasks.recreate(index))),
      Promise.all([5, 6, 7].map((index) => pathOf(tasks.create(index)))),
    ]);

    expect(removals.map(({ disk }) => disk)).toEqual(["gone", "gone"]);
    expect(recreations.map(({ kind }) => kind)).toEqual([
      "recreated",
      "recreated",
      "recreated",
    ]);
    const folder = join(creations[0] ?? "", "..");
    const names = [1, 2, 3, 5, 6, 7].map((index) =>
      index === 1 ? "fix-the-login" : `fix-the-login-${String(index)}`,
    );
    expect((await readdir(folder)).toSorted()).toEqual(names);
    for (const name of names) {
      expect(git(join(folder, name), "status", "--porcelain")).toBe("");
    }
    expect(
      git(root, "worktree", "list", "--porcelain").match(/^locked verdikt:/gmu),
    ).toHaveLength(names.length);
  });
});
