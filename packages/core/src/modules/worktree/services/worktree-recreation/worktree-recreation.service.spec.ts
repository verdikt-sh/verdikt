import { spawnSync } from "node:child_process";
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import {
  GitMissingException,
  GitTooOldException,
} from "@repo/core/libs/exceptions/exception";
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
const BRANCH = "ada/fix-the-login";
const PATH = `${WORKTREES}/fix-the-login`;

function taskIdOf(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-00000000000${String(index)}`;
}

function lockOf(index: number): string {
  return `verdikt:${taskIdOf(index)}`;
}

type Remotes = Record<string, string[]>;

interface Made {
  remotes?: Remotes;
  startRef?: string | null;
  index?: number;
  title?: string;
}

function kept(): Promise<void> {
  return Promise.resolve();
}

describe("WorktreeService.recreate", () => {
  let bed: TaskCreationBed;

  afterEach(async () => {
    await bed.module.close();
  });

  let repoId = "";

  async function made({
    remotes = {},
    startRef = null,
    index = 1,
    title = "Fix the login",
  }: Made = {}): Promise<string> {
    if (index === 1) {
      bed = await bootTaskCreation();
      ({ id: repoId } = await bed.addRepo({
        root: ROOT,
        userName: "Ada Lovelace",
        remotes,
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
        startRef,
      },
      kept,
    );
    expect(view.status).toBe("ready");
    return view.path ?? "";
  }

  async function removed(
    remotes: Remotes = {},
    startRef: string | null = null,
  ): Promise<void> {
    const path = await made({ remotes, startRef });
    expect(path).toBe(PATH);
    await expect(
      bed.module.get(WorktreeService).remove({
        taskId: taskIdOf(1),
        repoRoot: ROOT,
        discardUncommitted: false,
      }),
    ).resolves.toMatchObject({ git: "unregistered" });
    bed.disk.dropFolder(PATH);
  }

  function stale(): void {
    bed.disk.dropFolder(PATH);
    bed.git.dropFolder(PATH);
  }

  function recreate(branch: "kept" | "new-from-base" = "kept", index = 1) {
    return bed.module.get(WorktreeService).recreate({
      taskId: taskIdOf(index),
      repoRoot: ROOT,
      branch,
    });
  }

  it("brings a removed worktree back at the same path, on its kept branch, locked for its task", async () => {
    await removed();

    await expect(recreate()).resolves.toEqual({
      kind: "recreated",
      from: "local",
    });
    expect(bed.git.worktreesOf(ROOT)).toEqual([
      { path: PATH, branch: BRANCH, lockReason: lockOf(1) },
    ]);
  });

  it("says a task without a ready worktree has none", async () => {
    bed = await bootTaskCreation();

    await expect(recreate()).resolves.toEqual({ kind: "no-worktree" });
  });

  it("says git already holds a worktree whose folder is there", async () => {
    await made();

    await expect(recreate()).resolves.toEqual({
      kind: "already-registered",
      branch: BRANCH,
    });
  });

  it("refuses a path a folder occupies that git does not hold", async () => {
    await made();
    await bed.module.get(WorktreeService).remove({
      taskId: taskIdOf(1),
      repoRoot: ROOT,
      discardUncommitted: false,
    });

    await expect(recreate()).resolves.toEqual({ kind: "path-occupied" });
  });

  it("refuses a branch another worktree has checked out, even over its own stale entry", async () => {
    await made();
    stale();
    await bed.git.unlockWorktree({ git: "", root: ROOT, path: PATH });
    await bed.git.removeWorktree({
      git: "",
      root: ROOT,
      path: PATH,
      force: true,
    });
    await bed.git.addWorktree({
      git: "",
      root: ROOT,
      path: "/elsewhere/login",
      branch: BRANCH,
      base: BRANCH,
      lockReason: "theirs",
      create: false,
      force: false,
    });

    await expect(recreate()).resolves.toEqual({
      kind: "branch-elsewhere",
      path: "/elsewhere/login",
    });
  });

  it("refuses a branch that only several remotes hold", async () => {
    await removed({ origin: [BRANCH], fork: [BRANCH] });
    bed.git.dropBranch(ROOT, BRANCH);

    await expect(recreate()).resolves.toEqual({ kind: "branch-ambiguous" });
  });

  it("brings the branch back from the only remote that holds it", async () => {
    await removed({ origin: [BRANCH] });
    bed.git.dropBranch(ROOT, BRANCH);

    await expect(recreate()).resolves.toEqual({
      kind: "recreated",
      from: "remote",
    });
    await expect(
      bed.module.get(WorktreeService).branchOf({
        taskId: taskIdOf(1),
        repoRoot: ROOT,
      }),
    ).resolves.toMatchObject({ place: "local" });
  });

  it("says the kept branch is missing when nothing holds it any more", async () => {
    await removed();
    bed.git.dropBranch(ROOT, BRANCH);

    await expect(recreate()).resolves.toEqual({ kind: "branch-missing" });
  });

  it("starts the branch again from the base when asked, but never over a branch that still exists", async () => {
    await removed();

    await expect(recreate("new-from-base")).resolves.toEqual({
      kind: "branch-unavailable",
    });
    bed.git.dropBranch(ROOT, BRANCH);
    const add = vi.spyOn(bed.git, "addWorktree");

    await expect(recreate("new-from-base")).resolves.toEqual({
      kind: "recreated",
      from: "base",
    });
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({
        branch: BRANCH,
        base: "main",
        create: true,
        force: false,
      }),
    );
    expect(bed.git.worktreesOf(ROOT)).toEqual([
      { path: PATH, branch: BRANCH, lockReason: lockOf(1) },
    ]);
  });

  it("starts the branch again from the branch its task started from, or from the base once that one is gone", async () => {
    const startRef = "refs/heads/feat/login";
    bed = await bootTaskCreation();
    ({ id: repoId } = await bed.addRepo({
      root: ROOT,
      userName: "Ada Lovelace",
      branches: ["main", "feat/login"],
    }));
    const worktrees = bed.module.get(WorktreeService);
    await worktrees.create(
      {
        taskId: taskIdOf(1),
        repoId,
        repoRoot: ROOT,
        repoName: "platform",
        title: "Fix the login",
        prompt: "Fix the login",
        startRef,
      },
      kept,
    );
    stale();
    bed.git.dropBranch(ROOT, BRANCH);
    const at = { taskId: taskIdOf(1), repoRoot: ROOT };

    await expect(worktrees.branchOf(at)).resolves.toMatchObject({
      base: "feat/login",
    });
    const add = vi.spyOn(bed.git, "addWorktree");
    await recreate("new-from-base");
    expect(add).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ base: startRef }),
    );

    bed.git.dropBranch(ROOT, "feat/login");
    await expect(worktrees.branchOf(at)).resolves.toMatchObject({
      base: "main",
    });
  });

  it("starts the branch again from the base over its own stale entry whose ref was deleted", async () => {
    await made();
    stale();
    bed.git.dropBranch(ROOT, BRANCH);
    const add = vi.spyOn(bed.git, "addWorktree");

    await expect(recreate("new-from-base")).resolves.toEqual({
      kind: "recreated",
      from: "base",
    });
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ base: "main", create: true, force: true }),
    );
    expect(bed.git.worktreesOf(ROOT)).toEqual([
      { path: PATH, branch: BRANCH, lockReason: lockOf(1) },
    ]);
  });

  it("comes back on its detached commit all the same when the detached ref stays", async () => {
    await made();
    bed.git.switchTo(PATH, null);
    bed.git.commitWorktree(PATH);
    const commit = bed.git.headOf(PATH);
    await bed.module.get(WorktreeService).remove({
      taskId: taskIdOf(1),
      repoRoot: ROOT,
      discardUncommitted: false,
    });
    bed.disk.dropFolder(PATH);
    vi.spyOn(bed.git, "deleteRefs").mockResolvedValueOnce(false);

    await expect(recreate()).resolves.toEqual({
      kind: "recreated",
      from: "commit",
    });

    expect(bed.git.worktreesOf(ROOT)).toEqual([
      { path: PATH, branch: null, lockReason: lockOf(1) },
    ]);
    expect(bed.git.headOf(PATH)).toBe(commit);
    expect(bed.git.refsOf(ROOT)).toEqual([
      `refs/verdikt/detached/${taskIdOf(1)}/${commit ?? ""}`,
    ]);
  });

  it("leaves a stale detached entry as it is when its commit cannot be kept", async () => {
    await made();
    bed.git.switchTo(PATH, null);
    stale();
    vi.spyOn(bed.git, "setRef").mockResolvedValueOnce(false);
    const add = vi.spyOn(bed.git, "addWorktree");

    await expect(recreate()).resolves.toEqual({ kind: "unknown" });

    expect(add).not.toHaveBeenCalled();
    expect(bed.git.worktreesOf(ROOT)).toEqual([
      { path: PATH, branch: null, lockReason: lockOf(1) },
    ]);
  });

  it("leaves alone a stale entry someone else locked", async () => {
    await made();
    stale();
    await bed.git.unlockWorktree({ git: "", root: ROOT, path: PATH });
    await bed.git.lockWorktree({
      git: "",
      root: ROOT,
      path: PATH,
      reason: "x",
    });

    await expect(recreate()).resolves.toEqual({ kind: "locked-by-other" });
    expect(bed.git.worktreesOf(ROOT)).toEqual([
      { path: PATH, branch: BRANCH, lockReason: "x" },
    ]);
  });

  it("forces over its own stale entry, after lifting its lock", async () => {
    await made();
    stale();
    const add = vi.spyOn(bed.git, "addWorktree");

    await expect(recreate()).resolves.toEqual({
      kind: "recreated",
      from: "local",
    });
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ create: false, force: true, path: PATH }),
    );
    expect(bed.git.worktreesOf(ROOT)).toEqual([
      { path: PATH, branch: BRANCH, lockReason: lockOf(1) },
    ]);
  });

  it("says why a forced add failed, and locks the stale entry again", async () => {
    await made();
    stale();
    vi.spyOn(bed.git, "addWorktree").mockResolvedValue("timed-out");

    await expect(recreate()).resolves.toEqual({ kind: "timed-out" });
    expect(bed.git.worktreesOf(ROOT)).toEqual([
      { path: PATH, branch: BRANCH, lockReason: lockOf(1) },
    ]);
  });

  it.each([
    { why: "git refuses the lock", lock: () => Promise.resolve(false) },
    {
      why: "git cannot be launched",
      lock: () => Promise.reject(new Error("spawn EACCES")),
    },
  ])(
    "still says why a forced add failed, and logs the stale entry it could not lock again, when $why",
    async ({ lock }) => {
      await made();
      stale();
      vi.spyOn(bed.git, "addWorktree").mockResolvedValue("timed-out");
      vi.spyOn(bed.git, "lockWorktree").mockImplementation(lock);

      await expect(recreate()).resolves.toEqual({ kind: "timed-out" });
      expect(bed.logger.entries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            level: "warn",
            message: "a stale worktree entry could not be locked again",
            fields: expect.objectContaining({ path: PATH }),
          }),
        ]),
      );
    },
  );

  it.each([
    ["path-taken", "path-occupied"],
    ["branch-unavailable", "branch-unavailable"],
    ["repo-missing", "repo-missing"],
    ["base-missing", "base-missing"],
    ["unknown", "unknown"],
  ] as const)("turns a %s from git into %s", async (failure, kind) => {
    await removed();
    vi.spyOn(bed.git, "addWorktree").mockResolvedValue(failure);

    await expect(recreate()).resolves.toEqual({ kind });
  });

  it("locks the worktree when git added it without its lock", async () => {
    await removed();
    const add = bed.git.addWorktree.bind(bed.git);
    vi.spyOn(bed.git, "addWorktree").mockImplementation(async (input) => {
      const failure = await add(input);
      await bed.git.unlockWorktree(input);
      return failure;
    });

    await expect(recreate()).resolves.toMatchObject({ kind: "recreated" });
    expect(bed.git.worktreesOf(ROOT)).toEqual([
      { path: PATH, branch: BRANCH, lockReason: lockOf(1) },
    ]);
  });

  it("publishes nothing, for the worktree is not new to its task", async () => {
    await removed();
    const publish = vi.spyOn(bed.events, "publish");

    await expect(recreate()).resolves.toMatchObject({ kind: "recreated" });
    expect(publish).not.toHaveBeenCalled();
  });

  it("says the repo is missing when git cannot list it and it is gone, and unknown when it is there", async () => {
    await removed();
    vi.spyOn(bed.git, "worktrees").mockResolvedValue(null);

    await expect(recreate()).resolves.toEqual({ kind: "repo-missing" });
    bed.disk.makeFolder(ROOT);
    await expect(recreate()).resolves.toEqual({ kind: "unknown" });
  });

  it("adds nothing when its own lock on the stale entry cannot be lifted", async () => {
    await made();
    stale();
    vi.spyOn(bed.git, "unlockWorktree").mockResolvedValue(false);
    const add = vi.spyOn(bed.git, "addWorktree");

    await expect(recreate()).resolves.toEqual({ kind: "unknown" });
    expect(add).not.toHaveBeenCalled();
  });

  it("says unknown when git cannot list the repo and the disk cannot read it", async () => {
    await removed();
    vi.spyOn(bed.git, "worktrees").mockResolvedValue(null);
    bed.disk.failReads(true);

    await expect(recreate()).resolves.toEqual({ kind: "unknown" });
  });

  it("says unknown when the disk cannot say whether the folder is there", async () => {
    await removed();
    bed.disk.failReads(true);

    await expect(recreate()).resolves.toEqual({ kind: "unknown" });
  });

  it.each([
    ["git-missing", new GitMissingException("no git on the PATH")],
    ["git-too-old", new GitTooOldException("git 2.10")],
    ["unknown", new Error("boom")],
  ] as const)("says %s when git throws so", async (kind, error) => {
    await removed();
    vi.spyOn(bed.git, "worktrees").mockRejectedValue(error);

    await expect(recreate()).resolves.toEqual({ kind });
  });

  it("waits its turn behind a removal of the same repo", async () => {
    await made();
    const gate = Promise.withResolvers<"removed">();
    const remover = vi
      .spyOn(bed.git, "removeWorktree")
      .mockImplementationOnce(async (input) => {
        await gate.promise;
        bed.disk.dropFolder(PATH);
        return bed.git.removeWorktree(input);
      });
    const places = vi.spyOn(bed.git, "branchPlace");

    const removal = bed.module.get(WorktreeService).remove({
      taskId: taskIdOf(1),
      repoRoot: ROOT,
      discardUncommitted: false,
    });
    const recreation = recreate();
    await vi.waitFor(() => {
      expect(remover).toHaveBeenCalledTimes(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(places).not.toHaveBeenCalled();
    gate.resolve("removed");

    await expect(removal).resolves.toMatchObject({ git: "unregistered" });
    await expect(recreation).resolves.toEqual({
      kind: "recreated",
      from: "local",
    });
  });

  it("waits its turn behind a creation in the same repo", async () => {
    await removed();
    const gate = Promise.withResolvers<null>();
    const adder = vi
      .spyOn(bed.git, "addWorktree")
      .mockReturnValueOnce(gate.promise);
    const places = vi.spyOn(bed.git, "branchPlace");

    const creation = made({ index: 2, title: "Other" });
    const recreation = recreate();
    await vi.waitFor(() => {
      expect(adder).toHaveBeenCalledTimes(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(places).not.toHaveBeenCalled();
    gate.resolve(null);

    await creation;
    await expect(recreation).resolves.toMatchObject({ kind: "recreated" });
  });
});

describe("WorktreeService.branchOf", () => {
  let bed: TaskCreationBed;

  afterEach(async () => {
    await bed.module.close();
  });

  it("says where the task's branch lives and the base a new one would start from", async () => {
    bed = await bootTaskCreation();
    const repo = await bed.addRepo({ root: ROOT, userName: "Ada Lovelace" });
    const service = bed.module.get(WorktreeService);
    await service.create(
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

    await expect(
      service.branchOf({ taskId: taskIdOf(1), repoRoot: ROOT }),
    ).resolves.toEqual({ name: BRANCH, place: "local", base: "main" });
    bed.git.dropBranch(ROOT, BRANCH);
    await expect(
      service.branchOf({ taskId: taskIdOf(1), repoRoot: ROOT }),
    ).resolves.toEqual({ name: BRANCH, place: null, base: "main" });
    await expect(
      service.branchOf({ taskId: taskIdOf(2), repoRoot: ROOT }),
    ).resolves.toBeNull();
  });

  it("has no branch for a worktree that failed, and starts from HEAD in a repo with no branch to name", async () => {
    bed = await bootTaskCreation();
    const repo = await bed.addRepo({ root: ROOT, userName: "Ada Lovelace" });
    const service = bed.module.get(WorktreeService);
    const input = {
      repoId: repo.id,
      repoRoot: ROOT,
      repoName: "platform",
      title: "Fix the login",
      prompt: "Fix the login",
    };
    await service.create({ ...input, taskId: taskIdOf(1) }, kept);
    vi.spyOn(bed.git, "addWorktree").mockResolvedValueOnce("timed-out");
    await service.create({ ...input, taskId: taskIdOf(2) }, kept);
    vi.spyOn(bed.git, "defaultBase").mockResolvedValue(null);

    await expect(
      service.branchOf({ taskId: taskIdOf(2), repoRoot: ROOT }),
    ).resolves.toBeNull();
    await expect(
      service.branchOf({ taskId: taskIdOf(1), repoRoot: ROOT }),
    ).resolves.toEqual({ name: BRANCH, place: "local", base: "HEAD" });
  });

  it("answers nothing, and logs it, when git cannot say where the branch is", async () => {
    bed = await bootTaskCreation();
    const repo = await bed.addRepo({ root: ROOT, userName: "Ada Lovelace" });
    const service = bed.module.get(WorktreeService);
    await service.create(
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
    vi.spyOn(bed.git, "branchPlace").mockRejectedValue(
      new Error("spawn EACCES"),
    );

    await expect(
      service.branchOf({ taskId: taskIdOf(1), repoRoot: ROOT }),
    ).resolves.toBeNull();
    expect(bed.logger.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          level: "warn",
          message: "the branch of a task could not be read",
        }),
      ]),
    );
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
  const result = spawnSync("git", args, { cwd, env: SETUP_ENV });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  }
  return String(result.stdout);
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

describe("WorktreeService.recreate on this device's git and disk", () => {
  let processes: RealProcessBed;
  let bed: TaskCreationBed;
  let top: string;
  const runs: string[][] = [];

  afterEach(async () => {
    await bed.module.close();
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  async function made(): Promise<{ root: string; path: string }> {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-recreate-")));
    const root = join(top, "platform");
    git(top, "init", "--quiet", "--initial-branch=main", root);
    git(root, "config", "user.name", "Ada Lovelace");
    await writeFile(join(root, "file.txt"), "content\n");
    git(root, "add", "file.txt");
    git(root, "commit", "--quiet", "-m", "first");
    processes = await bootRealProcessService();
    const service = processes.service;
    bed = await bootTaskCreation({
      overrides: realGitAndDisk({
        processes: {
          run: (input) => {
            runs.push(input.args);
            return service.run(input);
          },
        },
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
    return { root, path: view.path ?? "" };
  }

  async function listedAfterRecreation(root: string): Promise<string[]> {
    runs.length = 0;
    await expect(
      bed.module.get(WorktreeService).recreate({
        taskId: taskIdOf(1),
        repoRoot: root,
        branch: "kept",
      }),
    ).resolves.toEqual({ kind: "recreated", from: "local" });
    expect(runs.some((args) => args.includes("add"))).toBe(true);
    expect(runs.filter((args) => args.includes("fetch"))).toEqual([]);
    return git(root, "worktree", "list", "--porcelain").split("\n\n");
  }

  it("brings a removed worktree back at the same path, with its branch and its lock", async () => {
    const { root, path } = await made();
    await expect(
      bed.module.get(WorktreeService).remove({
        taskId: taskIdOf(1),
        repoRoot: root,
        discardUncommitted: false,
      }),
    ).resolves.toMatchObject({ git: "unregistered", disk: "gone" });

    const listed = await listedAfterRecreation(root);

    expect(await exists(join(path, "file.txt"))).toBe(true);
    expect(listed[1]?.split("\n")).toEqual([
      `worktree ${await realpath(path)}`,
      expect.stringMatching(/^HEAD [0-9a-f]+$/u),
      `branch refs/heads/${BRANCH}`,
      `locked ${lockOf(1)}`,
    ]);
  });

  it("brings back a worktree whose folder someone deleted by hand", async () => {
    const { root, path } = await made();
    await rm(path, { recursive: true, force: true });

    const listed = await listedAfterRecreation(root);

    expect(await exists(join(path, "file.txt"))).toBe(true);
    expect(listed.filter((block) => block.includes("worktree "))).toHaveLength(
      2,
    );
    expect(listed[1]).toContain(`locked ${lockOf(1)}`);
  });

  it("starts a new branch from the base over a stale locked entry whose folder and ref were deleted", async () => {
    const { root, path } = await made();
    const branch = git(path, "branch", "--show-current").trim();
    await rm(path, { recursive: true, force: true });
    git(root, "update-ref", "-d", `refs/heads/${branch}`);
    const before = git(root, "worktree", "list", "--porcelain").split("\n\n");

    await expect(
      bed.module.get(WorktreeService).recreate({
        taskId: taskIdOf(1),
        repoRoot: root,
        branch: "new-from-base",
      }),
    ).resolves.toEqual({ kind: "recreated", from: "base" });

    const listed = git(root, "worktree", "list", "--porcelain").split("\n\n");
    expect(await exists(join(path, "file.txt"))).toBe(true);
    expect(listed[0]).toBe(before[0]);
    expect(
      listed
        .filter((block) => block.startsWith(`worktree ${path}\n`))
        .map((block) => block.trim().split("\n")),
    ).toEqual([
      [
        `worktree ${path}`,
        expect.stringMatching(/^HEAD [0-9a-f]+$/u),
        `branch refs/heads/${branch}`,
        `locked ${lockOf(1)}`,
      ],
    ]);
    expect(git(root, "rev-parse", branch)).toBe(git(root, "rev-parse", "main"));
  });

  it("keeps the documents of a task through its removal, and puts them back in the recreated worktree", async () => {
    const { root, path } = await made();
    const service = bed.module.get(WorktreeService);
    const taskFolder = `.verdikt/tasks/${basename(path)}`;
    await writeFile(join(path, taskFolder, "plan.md"), "The plan\n");
    await mkdir(join(path, "docs"));
    await writeFile(join(path, "docs/notes.md"), "Notes\n");
    await expect(
      service.keepDocuments({
        taskId: taskIdOf(1),
        paths: [taskFolder, "docs/notes.md"],
      }),
    ).resolves.toEqual({
      kept: [`${taskFolder}/plan.md`, `${taskFolder}/task.md`, "docs/notes.md"],
      skipped: [],
    });
    await expect(
      service.remove({
        taskId: taskIdOf(1),
        repoRoot: root,
        discardUncommitted: true,
      }),
    ).resolves.toMatchObject({ git: "unregistered", disk: "gone" });
    await expect(service.folderOf(taskIdOf(1))).resolves.toBe("missing");

    await listedAfterRecreation(root);
    await expect(service.putBackDocuments(taskIdOf(1))).resolves.toEqual({
      putBack: [
        `${taskFolder}/plan.md`,
        `${taskFolder}/task.md`,
        "docs/notes.md",
      ],
      alreadyThere: [],
      failed: [],
    });

    await expect(
      readFile(join(path, taskFolder, "plan.md"), "utf8"),
    ).resolves.toBe("The plan\n");
    await expect(readFile(join(path, "docs/notes.md"), "utf8")).resolves.toBe(
      "Notes\n",
    );
    await expect(service.uncommittedOf(taskIdOf(1))).resolves.toMatchObject({
      kind: "listed",
      files: [{ path: "docs/notes.md", status: "untracked" }],
      total: 1,
    });
  });
});
