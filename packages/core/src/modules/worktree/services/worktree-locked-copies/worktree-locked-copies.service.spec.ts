import { spawnSync } from "node:child_process";
import {
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type * as TimersPromises from "node:timers/promises";

import { ofType } from "@nestjs/cqrs";
import { InMemoryLockedCopiesDiskAdapter } from "@repo/core/modules/worktree/adapters/locked-copies-disk/in-memory-locked-copies-disk.adapter";
import {
  LOCKED_COPIES_DISK_PORT,
  type LockedCopiesFiles,
} from "@repo/core/modules/worktree/adapters/locked-copies-disk/locked-copies-disk.port";
import { WorktreeReadyEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-ready.event";
import {
  LOCKED_COPIES_WAIT_MS,
  type LockedCopiesProvider,
} from "@repo/core/modules/worktree/services/worktree-locked-copies/worktree-locked-copies.service";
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

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";

const bound = vi.hoisted(() => ({
  waited: vi.fn<(ms: number) => Promise<void> | null>(() => null),
}));

vi.mock("node:timers/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof TimersPromises>();
  return {
    ...actual,
    setTimeout: async (...args: Parameters<typeof actual.setTimeout>) => {
      const driven = bound.waited(args[0] ?? 0);
      if (driven === null) return actual.setTimeout(...args);
      await driven;
      return args[1];
    },
  };
});

const READ_ONLY = 0o444;

const PERMISSIONS = 0o777;

function lockedContent(text = "# Their plan"): LockedCopiesFiles {
  return {
    files: [{ path: "plan.md", content: new TextEncoder().encode(text) }],
    kept: [],
  };
}

function kept(): Promise<void> {
  return Promise.resolve();
}

interface Creation {
  repoId: string;
  root: string;
  lockedCopies: LockedCopiesProvider;
}

function createInput({ repoId, root, lockedCopies }: Creation) {
  return {
    taskId: TASK_ID,
    repoId,
    repoRoot: root,
    repoName: "platform",
    title: "Fix the login",
    prompt: "Fix the login",
    lockedCopies,
  };
}

describe("WorktreeService and the locked copies, on fakes", () => {
  let bed: TaskCreationBed;

  afterEach(async () => {
    bound.waited.mockReset().mockReturnValue(null);
    await bed.module.close();
  });

  async function created(lockedCopies: LockedCopiesProvider) {
    bed = await bootTaskCreation();
    const repo = await bed.addRepo({ root: "/code/platform" });
    return bed.module
      .get(WorktreeService)
      .create(
        createInput({ repoId: repo.id, root: "/code/platform", lockedCopies }),
        kept,
      );
  }

  function disk(): InMemoryLockedCopiesDiskAdapter {
    const adapter = bed.module.get<symbol, unknown>(LOCKED_COPIES_DISK_PORT);
    if (!(adapter instanceof InMemoryLockedCopiesDiskAdapter)) {
      throw new TypeError("the bed does not run the fake locked copies disk");
    }
    return adapter;
  }

  it.each([
    {
      name: "throws",
      provider: () => Promise.reject(new Error("the server is gone")),
    },
    { name: "gives nothing", provider: () => Promise.resolve(null) },
  ])(
    "leaves the worktree ready when the locked copies $name",
    async ({ provider }) => {
      const view = await created(provider);

      expect(view.status).toBe("ready");
      expect(disk().writes).toEqual([]);
    },
  );

  it("leaves the worktree ready, and says why, when the locked copies cannot be written", async () => {
    const view = await created(() =>
      Promise.resolve({
        files: [{ path: "../escape.md", content: new Uint8Array() }],
        kept: [],
      }),
    );

    expect(view.status).toBe("ready");
    expect(disk().writes).toEqual([]);
    expect(bed.logger.messages("warn")).toContain(
      "the locked copies could not be written",
    );
  });

  it("leaves the worktree ready without its locked copies when the reading takes longer than its bound", async () => {
    const reached = Promise.withResolvers<void>();
    bound.waited.mockImplementation((ms) =>
      ms === LOCKED_COPIES_WAIT_MS ? reached.promise : null,
    );
    bed = await bootTaskCreation();
    const repo = await bed.addRepo({ root: "/code/platform" });

    const making = bed.module.get(WorktreeService).create(
      createInput({
        repoId: repo.id,
        root: "/code/platform",
        lockedCopies: () =>
          new Promise<LockedCopiesFiles | null>(() => undefined),
      }),
      kept,
    );
    await vi.waitFor(() => {
      expect(bound.waited).toHaveBeenCalledWith(LOCKED_COPIES_WAIT_MS);
    });
    reached.resolve();

    await expect(making).resolves.toMatchObject({ status: "ready" });
    expect(disk().writes).toEqual([]);
  });

  it("writes the locked copies into the task folder of a ready worktree, named after the worktree when no folder is given", async () => {
    const view = await created(() => Promise.resolve(null));

    await expect(
      bed.module.get(WorktreeService).writeLockedCopies({
        taskId: TASK_ID,
        content: lockedContent(),
        folder: null,
      }),
    ).resolves.toEqual({ written: 1, removed: 0 });

    expect(disk().shown(view.path ?? "")).toMatchObject({
      [`${basename(view.path ?? "")}/plan.md`]: "# Their plan",
    });
  });

  it("writes the locked copies into the task folder it is given, and gives that folder as the locked one", async () => {
    const view = await created(() => Promise.resolve(null));
    const worktrees = bed.module.get(WorktreeService);

    await worktrees.writeLockedCopies({
      taskId: TASK_ID,
      content: lockedContent(),
      folder: "ship-the-sync",
    });

    expect(disk().shown(view.path ?? "")).toMatchObject({
      "ship-the-sync/plan.md": "# Their plan",
    });
    await expect(
      worktrees.lockedFolderOf(TASK_ID, "ship-the-sync"),
    ).resolves.toBe(
      join(view.path ?? "", ".verdikt", "tasks", "ship-the-sync"),
    );
  });

  it.each(["..", "../escape", "/etc", "deep/inside", "back\\slash"])(
    "writes the locked copies into the worktree's own folder, and locks that one, when the folder it is given is %j, not a single safe name",
    async (folder) => {
      const view = await created(() => Promise.resolve(null));
      const worktrees = bed.module.get(WorktreeService);
      const own = basename(view.path ?? "");

      await worktrees.writeLockedCopies({
        taskId: TASK_ID,
        content: lockedContent(),
        folder,
      });

      expect(disk().writes.map(({ content }) => content.folder)).toEqual([own]);
      await expect(worktrees.lockedFolderOf(TASK_ID, folder)).resolves.toBe(
        join(view.path ?? "", ".verdikt", "tasks", own),
      );
    },
  );

  it("writes nothing into a worktree that is not ready", async () => {
    bed = await bootTaskCreation();

    await expect(
      bed.module.get(WorktreeService).writeLockedCopies({
        taskId: TASK_ID,
        content: lockedContent(),
        folder: null,
      }),
    ).resolves.toBeNull();
    expect(disk().writes).toEqual([]);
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

describe("WorktreeService and the locked copies, on this device's git and disk", () => {
  let processes: RealProcessBed;
  let bed: TaskCreationBed;
  let top: string;

  afterEach(async () => {
    await bed.module.close();
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  it("puts the read only copies and their .gitignore on the disk before the worktree is ready, and git ignores them", async () => {
    top = await realpath(
      await mkdtemp(join(tmpdir(), "verdikt-locked-copies-")),
    );
    const root = join(top, "platform");
    git(top, "init", "--quiet", "--initial-branch=main", root);
    await writeFile(join(root, "README.md"), "# Platform\n");
    git(root, "add", "README.md");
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
    const seen: Promise<string[]>[] = [];
    bed.events.pipe(ofType(WorktreeReadyEvent)).subscribe((event) => {
      seen.push(
        readdir(
          join(
            event.worktreePath,
            ".verdikt",
            "tasks",
            basename(event.worktreePath),
          ),
        ),
      );
    });

    const view = await bed.module.get(WorktreeService).create(
      createInput({
        repoId,
        root,
        lockedCopies: () => Promise.resolve(lockedContent()),
      }),
      kept,
    );

    expect(view.status).toBe("ready");
    await expect(Promise.all(seen)).resolves.toEqual([["plan.md"]]);
    const path = view.path ?? "";
    const folder = await bed.module
      .get(WorktreeService)
      .lockedFolderOf(TASK_ID);
    expect(folder).toBe(join(path, ".verdikt", "tasks", basename(path)));
    const copy = join(folder ?? "", "plan.md");
    await expect(readFile(copy, "utf8")).resolves.toBe("# Their plan");
    expect((await stat(copy)).mode & PERMISSIONS).toBe(READ_ONLY);
    expect(git(path, "status", "--porcelain", "--", ".verdikt/tasks")).toBe("");
    git(root, "worktree", "remove", "--force", "--force", path);
    await expect(readdir(path)).rejects.toThrow(/ENOENT/u);
  });
});
