import { spawnSync } from "node:child_process";
import {
  access,
  chmod,
  mkdtemp,
  realpath,
  rm,
  writeFile,
  mkdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  GitMissingException,
  GitTooOldException,
} from "@repo/core/libs/exceptions/exception";
import type { GitWorktreeEntry } from "@repo/core/modules/git/git.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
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

function taskIdOf(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-00000000000${String(index)}`;
}

function pathOf(path: string | null): string {
  if (path === null) {
    throw new Error("the worktree was not made");
  }
  return path;
}

function kept(): Promise<void> {
  return Promise.resolve();
}

function mainEntry(path: string): GitWorktreeEntry {
  return {
    path,
    branch: "main",
    commit: null,
    main: true,
    locked: null,
    prunable: false,
  };
}

describe("WorktreeService.remove", () => {
  let bed: TaskCreationBed;

  afterEach(async () => {
    await bed.module.close();
  });

  let repoId = "";

  async function made(index = 1, title = "Fix the login"): Promise<string> {
    if (index === 1) {
      ({ id: repoId } = await bed.addRepo({
        root: ROOT,
        userName: "Ada Lovelace",
      }));
    }
    const view = await bed.module.get(WorktreeService).create(
      {
        taskId: taskIdOf(index),
        repoId,
        repoRoot: ROOT,
        repoName: "platform",
        title,
        prompt: title,
      },
      kept,
    );
    return pathOf(view.path);
  }

  function remove(index = 1, discardUncommitted = false) {
    return bed.module.get(WorktreeService).remove({
      taskId: taskIdOf(index),
      repoRoot: ROOT,
      discardUncommitted,
    });
  }

  it("removes a clean worktree through git, and leaves its row as it was", async () => {
    bed = await bootTaskCreation();
    const path = await made();
    const before = await bed.worktreeRows.getById(taskIdOf(1));

    await expect(remove()).resolves.toMatchObject({
      git: "unregistered",
      stopped: null,
    });

    expect(bed.git.worktreesOf(ROOT)).toEqual([]);
    expect(path).toBe(`${WORKTREES}/fix-the-login`);
    await expect(bed.worktreeRows.getById(taskIdOf(1))).resolves.toEqual(
      before,
    );
  });

  it("says a task without a ready worktree has none", async () => {
    bed = await bootTaskCreation();

    await expect(remove(4)).resolves.toEqual({
      git: "unregistered",
      disk: "unknown",
      stopped: "no-worktree",
    });
  });

  it("says git no longer holds a worktree it already forgot", async () => {
    bed = await bootTaskCreation();
    const path = await made();
    bed.disk.makeFolder(path);
    await bed.git.unlockWorktree({ git: "", root: ROOT, path });
    await bed.git.removeWorktree({ git: "", root: ROOT, path, force: true });
    const remover = vi.spyOn(bed.git, "removeWorktree");

    await expect(remove()).resolves.toEqual({
      git: "unregistered",
      disk: "present",
      stopped: null,
    });
    expect(remover).not.toHaveBeenCalled();
  });

  it("refuses a folder whose real path leads out of the worktrees", async () => {
    bed = await bootTaskCreation();
    const path = await made();
    bed.disk.link(path, "/code/elsewhere");
    const remover = vi.spyOn(bed.git, "removeWorktree");

    await expect(remove()).resolves.toEqual({
      git: "registered",
      disk: "present",
      stopped: "outside-worktrees",
    });
    expect(remover).not.toHaveBeenCalled();
  });

  it("refuses a link, even one that stays in the worktrees", async () => {
    bed = await bootTaskCreation();
    const path = await made();
    bed.disk.link(path, `${WORKTREES}/other`);
    bed.disk.makeFolder(`${WORKTREES}/other`);

    await expect(remove()).resolves.toMatchObject({
      git: "registered",
      stopped: "not-a-folder",
    });
  });

  it("refuses a folder that holds the repository", async () => {
    bed = await bootTaskCreation();
    const path = await made();
    bed.disk.makeFolder(path);

    await expect(
      bed.module.get(WorktreeService).remove({
        taskId: taskIdOf(1),
        repoRoot: `${path}/inner`,
        discardUncommitted: true,
      }),
    ).resolves.toEqual({
      git: "registered",
      disk: "present",
      stopped: "repo-root",
    });
  });

  it("refuses the entry git calls its main worktree", async () => {
    bed = await bootTaskCreation();
    const path = await made();
    vi.spyOn(bed.git, "worktrees").mockResolvedValue([mainEntry(path)]);
    const remover = vi.spyOn(bed.git, "removeWorktree");

    await expect(remove()).resolves.toMatchObject({
      git: "registered",
      stopped: "repo-root",
    });
    expect(remover).not.toHaveBeenCalled();
  });

  it("refuses a folder on another volume", async () => {
    bed = await bootTaskCreation();
    const path = await made();
    bed.disk.makeFolder(path);
    bed.disk.otherDevice(path);

    await expect(remove()).resolves.toEqual({
      git: "registered",
      disk: "present",
      stopped: "other-device",
    });
  });

  it("leaves alone a worktree someone else locked", async () => {
    bed = await bootTaskCreation();
    const path = await made();
    await bed.git.unlockWorktree({ git: "", root: ROOT, path });
    await bed.git.lockWorktree({ git: "", root: ROOT, path, reason: "mine" });
    const unlock = vi.spyOn(bed.git, "unlockWorktree");

    await expect(remove()).resolves.toMatchObject({
      git: "registered",
      stopped: "locked-by-other",
    });
    expect(unlock).not.toHaveBeenCalled();
    expect(bed.git.worktreesOf(ROOT)[0]?.lockReason).toBe("mine");
  });

  it("keeps uncommitted work unless told to discard it, and locks the worktree again", async () => {
    bed = await bootTaskCreation();
    const path = await made();
    bed.git.dirty(path);

    await expect(remove()).resolves.toMatchObject({
      git: "registered",
      stopped: "uncommitted",
    });
    expect(bed.git.worktreesOf(ROOT)).toEqual([
      {
        path,
        branch: "ada/fix-the-login",
        lockReason: `verdikt:${taskIdOf(1)}`,
      },
    ]);

    await expect(remove(1, true)).resolves.toMatchObject({
      git: "unregistered",
      stopped: null,
    });
  });

  it.each([
    ["timed-out", "timed-out"],
    ["failed", "unknown"],
  ] as const)(
    "says git %s, and locks the worktree again",
    async (removal, stop) => {
      bed = await bootTaskCreation();
      await made();
      vi.spyOn(bed.git, "removeWorktree").mockResolvedValue(removal);

      await expect(remove()).resolves.toMatchObject({
        git: "registered",
        stopped: stop,
      });
      expect(bed.git.worktreesOf(ROOT)[0]?.lockReason).toBe(
        `verdikt:${taskIdOf(1)}`,
      );
    },
  );

  it("removes a worktree someone unlocked without unlocking it again", async () => {
    bed = await bootTaskCreation();
    const path = await made();
    await bed.git.unlockWorktree({ git: "", root: ROOT, path });
    const unlock = vi.spyOn(bed.git, "unlockWorktree");

    await expect(remove()).resolves.toMatchObject({
      git: "unregistered",
      stopped: null,
    });
    expect(unlock).not.toHaveBeenCalled();
  });

  it("counts the worktree as kept, and locks it again, when git cannot list them after the removal", async () => {
    bed = await bootTaskCreation();
    await made();
    const listed = await bed.git.worktrees({ git: "", root: ROOT });
    vi.spyOn(bed.git, "worktrees")
      .mockResolvedValueOnce(listed)
      .mockResolvedValueOnce(null);
    vi.spyOn(bed.git, "removeWorktree").mockResolvedValue("failed");

    await expect(remove()).resolves.toMatchObject({
      git: "registered",
      stopped: "unknown",
    });
    expect(bed.git.worktreesOf(ROOT)[0]?.lockReason).toBe(
      `verdikt:${taskIdOf(1)}`,
    );
  });

  it("stops, and removes nothing, when the task's own lock cannot be lifted", async () => {
    bed = await bootTaskCreation();
    await made();
    vi.spyOn(bed.git, "unlockWorktree").mockResolvedValue(false);
    const remover = vi.spyOn(bed.git, "removeWorktree");

    await expect(remove()).resolves.toMatchObject({
      git: "registered",
      stopped: "unknown",
    });
    expect(remover).not.toHaveBeenCalled();
  });

  it.each([
    ["removing it", "removeWorktree"],
    ["listing the worktrees after", "worktrees"],
  ] as const)(
    "locks the worktree again when git throws while %s",
    async (_while, method) => {
      bed = await bootTaskCreation();
      await made();
      const listed = await bed.git.worktrees({ git: "", root: ROOT });
      const lister = vi
        .spyOn(bed.git, "worktrees")
        .mockResolvedValueOnce(listed);
      const remover = vi.spyOn(bed.git, "removeWorktree");
      if (method === "worktrees") {
        remover.mockResolvedValue("failed");
        lister.mockRejectedValueOnce(new Error("boom"));
      } else {
        remover.mockRejectedValue(new Error("boom"));
      }

      await expect(remove()).resolves.toMatchObject({
        git: "registered",
        stopped: "unknown",
      });
      expect(bed.git.worktreesOf(ROOT)[0]?.lockReason).toBe(
        `verdikt:${taskIdOf(1)}`,
      );
    },
  );

  it("hands git the real path the guard let through, not the row's", async () => {
    bed = await bootTaskCreation();
    const path = await made();
    const real = "/fake/home/Verdikt/worktrees/platform-real";
    bed.disk.link(WORKTREES, real);
    bed.disk.makeFolder(`${real}/fix-the-login`);
    vi.spyOn(bed.git, "unlockWorktree").mockResolvedValue(true);
    const remover = vi
      .spyOn(bed.git, "removeWorktree")
      .mockResolvedValue("removed");

    await remove();

    expect(path).toBe(`${WORKTREES}/fix-the-login`);
    expect(remover).toHaveBeenCalledWith(
      expect.objectContaining({ path: `${real}/fix-the-login` }),
    );
  });

  it("reads the worktree when its turn in the line comes", async () => {
    bed = await bootTaskCreation();
    await made(1);
    await made(2, "Other");
    const gate = Promise.withResolvers<"removed">();
    const remover = vi
      .spyOn(bed.git, "removeWorktree")
      .mockReturnValueOnce(gate.promise);
    const first = remove(1);
    await vi.waitFor(() => {
      expect(remover).toHaveBeenCalledTimes(1);
    });

    const second = remove(2);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const row = await bed.worktreeRows.getById(taskIdOf(2));
    if (row === null) {
      throw new Error("the second worktree was not written down");
    }
    await bed.worktreeRows.delete(row);
    gate.resolve("removed");

    await expect(second).resolves.toMatchObject({ stopped: "no-worktree" });
    await first;
    expect(remover).toHaveBeenCalledTimes(1);
  });

  it("says unknown when git cannot list the worktrees", async () => {
    bed = await bootTaskCreation();
    await made();
    vi.spyOn(bed.git, "worktrees").mockResolvedValue(null);

    await expect(remove()).resolves.toMatchObject({
      git: "registered",
      stopped: "unknown",
    });
  });

  it.each([
    ["git-missing", new GitMissingException("no git on the PATH")],
    ["git-too-old", new GitTooOldException("git 2.10")],
    ["unknown", new Error("boom")],
  ] as const)("stops with %s when git throws so", async (stop, error) => {
    bed = await bootTaskCreation();
    await made();
    vi.spyOn(bed.git, "worktrees").mockRejectedValue(error);

    await expect(remove()).resolves.toMatchObject({
      git: "registered",
      stopped: stop,
    });
  });

  it("removes the worktrees of one repo one after the other", async () => {
    bed = await bootTaskCreation();
    await made(1);
    await made(2, "Other");
    const gate = Promise.withResolvers<"removed">();
    const remover = vi
      .spyOn(bed.git, "removeWorktree")
      .mockReturnValueOnce(gate.promise);

    const first = remove(1);
    const second = remove(2);
    await vi.waitFor(() => {
      expect(remover).toHaveBeenCalledTimes(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(remover).toHaveBeenCalledTimes(1);
    gate.resolve("removed");

    await expect(second).resolves.toMatchObject({ stopped: null });
    await expect(first).resolves.toMatchObject({ git: "registered" });
    expect(remover).toHaveBeenCalledTimes(2);
  });
});

describe("WorktreeService.folderOf", () => {
  let bed: TaskCreationBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function made(): Promise<string> {
    const repo = await bed.addRepo({ root: ROOT, userName: "Ada Lovelace" });
    const view = await bed.module.get(WorktreeService).create(
      {
        taskId: taskIdOf(1),
        repoId: repo.id,
        repoRoot: ROOT,
        repoName: "platform",
        title: "Fix the login",
        prompt: "Fix the login",
      },
      kept,
    );
    return pathOf(view.path);
  }

  it("says whether the folder of a task's worktree is there", async () => {
    bed = await bootTaskCreation();
    const path = await made();
    const service = bed.module.get(WorktreeService);

    await expect(service.folderOf(taskIdOf(1))).resolves.toBe("present");
    bed.disk.dropFolder(path);
    await expect(service.folderOf(taskIdOf(1))).resolves.toBe("missing");
    bed.disk.failReads(true);
    await expect(service.folderOf(taskIdOf(1))).resolves.toBe("unknown");
  });

  it("does not know the folder of a task without a worktree", async () => {
    bed = await bootTaskCreation();

    await expect(
      bed.module.get(WorktreeService).folderOf(taskIdOf(4)),
    ).resolves.toBe("unknown");
  });
});

describe("WorktreeService.uncommittedOf", () => {
  let bed: TaskCreationBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function made(): Promise<string> {
    const repo = await bed.addRepo({ root: ROOT, userName: "Ada Lovelace" });
    const view = await bed.module.get(WorktreeService).create(
      {
        taskId: taskIdOf(1),
        repoId: repo.id,
        repoRoot: ROOT,
        repoName: "platform",
        title: "Fix the login",
        prompt: "Fix the login",
      },
      kept,
    );
    return pathOf(view.path);
  }

  it("lists the work a removal would lose", async () => {
    bed = await bootTaskCreation();
    const path = await made();
    const service = bed.module.get(WorktreeService);

    await expect(service.uncommittedOf(taskIdOf(1))).resolves.toEqual({
      kind: "listed",
      files: [],
      total: 0,
    });
    bed.git.dirty(path);
    await expect(service.uncommittedOf(taskIdOf(1))).resolves.toEqual({
      kind: "listed",
      files: [{ path: "file.txt", status: "modified", added: 1, removed: 1 }],
      total: 1,
    });
  });

  it("knows no loss for a task without a ready worktree", async () => {
    bed = await bootTaskCreation();

    await expect(
      bed.module.get(WorktreeService).uncommittedOf(taskIdOf(4)),
    ).resolves.toBeNull();
  });

  it("says the work is unreadable when git throws", async () => {
    bed = await bootTaskCreation();
    await made();
    vi.spyOn(bed.git, "uncommitted").mockRejectedValue(new Error("boom"));

    await expect(
      bed.module.get(WorktreeService).uncommittedOf(taskIdOf(1)),
    ).resolves.toEqual({ kind: "unreadable" });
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

function git(cwd: string, ...args: string[]): void {
  const result = spawnSync("git", args, { cwd, env: SETUP_ENV });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

const RUNS_AS_ROOT = process.getuid?.() === 0;

describe("WorktreeService.remove on this device's git and disk", () => {
  let processes: RealProcessBed;
  let bed: TaskCreationBed;
  let top: string;
  let locked: string | null = null;

  afterEach(async () => {
    const held = locked;
    locked = null;
    if (held !== null) {
      await chmod(held, 0o755);
    }
    await bed.module.close();
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  async function made(): Promise<{ root: string; path: string }> {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-removal-")));
    const root = join(top, "platform");
    git(top, "init", "--quiet", "--initial-branch=main", root);
    git(root, "config", "user.name", "Ada Lovelace");
    await mkdir(join(root, "kept"));
    await writeFile(join(root, "kept", "file.txt"), "content\n");
    git(root, "add", "kept/file.txt");
    git(root, "commit", "--quiet", "-m", "first");
    processes = await bootRealProcessService();
    bed = await bootTaskCreation({
      overrides: realGitAndDisk({
        processes: processes.service,
        path: SETUP_ENV.PATH,
        keptDocuments: join(top, "archived-documents"),
      }),
    });
    const repoId = await bed.seedRepo(root);
    const view = await bed.module.get(WorktreeService).create(
      {
        taskId: taskIdOf(1),
        repoId,
        repoRoot: root,
        repoName: "platform",
        title: "Fix the login",
        prompt: "Fix the login",
      },
      kept,
    );
    return { root, path: pathOf(view.path) };
  }

  it("lets git delete the folder and forget the worktree", async () => {
    const { root, path } = await made();

    await expect(
      bed.module.get(WorktreeService).remove({
        taskId: taskIdOf(1),
        repoRoot: root,
        discardUncommitted: false,
      }),
    ).resolves.toEqual({ git: "unregistered", disk: "gone", stopped: null });
    expect(await exists(path)).toBe(false);
  });

  it.skipIf(RUNS_AS_ROOT)(
    "says the folder is still there when git could not delete all of it, and deletes nothing itself",
    async () => {
      const { root, path } = await made();
      locked = join(path, "kept");
      await chmod(locked, 0o555);

      await expect(
        bed.module.get(WorktreeService).remove({
          taskId: taskIdOf(1),
          repoRoot: root,
          discardUncommitted: false,
        }),
      ).resolves.toEqual({
        git: "unregistered",
        disk: "present",
        stopped: null,
      });
      expect(await exists(join(locked, "file.txt"))).toBe(true);
    },
  );
});
