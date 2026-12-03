import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { WorktreeAggregate } from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const ROOT = "/code/platform";
const WORKTREES = "/fake/home/Verdikt/worktrees/platform";

async function addRepo(bed: TaskCreationBed): Promise<string> {
  const repo = await bed.addRepo({ root: ROOT, userName: "Ada Lovelace" });
  return repo.id;
}

function input({
  repoId,
  index,
  title = "Fix the login",
}: {
  repoId: string;
  index: number;
  title?: string;
}) {
  return {
    taskId: `0190a3c2-7b1e-7c00-8000-00000000000${String(index)}`,
    repoId,
    repoRoot: ROOT,
    repoName: "platform",
    title,
    prompt: title,
  };
}

function kept(): Promise<void> {
  return Promise.resolve();
}

describe("WorktreeService", () => {
  let bed: TaskCreationBed;

  afterEach(async () => {
    vi.useRealTimers();
    await bed.module.close();
  });

  it("makes the worktrees of one repo one after the other, so two tasks of the same title get two names", async () => {
    bed = await bootTaskCreation();
    const repoId = await addRepo(bed);
    const service = bed.module.get(WorktreeService);

    const [first, second] = await Promise.all([
      service.create(input({ repoId, index: 1 }), kept),
      service.create(input({ repoId, index: 2 }), kept),
    ]);

    expect(first.branch).toBe("ada/fix-the-login");
    expect(second.branch).toBe("ada/fix-the-login-2");
    expect([first.status, second.status]).toEqual(["ready", "ready"]);
  });

  it("keeps making worktrees after one failed in its line", async () => {
    bed = await bootTaskCreation();
    const repoId = await addRepo(bed);
    const service = bed.module.get(WorktreeService);
    vi.spyOn(bed.git, "worktrees").mockRejectedValueOnce(new Error("boom"));

    const [first, second] = await Promise.all([
      service.create(input({ repoId, index: 1 }), kept),
      service.create(input({ repoId, index: 2, title: "Other" }), kept),
    ]);

    expect(first.failure).toBe("unknown");
    expect(second.status).toBe("ready");
  });

  it("does not reuse the folder of a worktree it failed to make", async () => {
    bed = await bootTaskCreation();
    const repoId = await addRepo(bed);
    const service = bed.module.get(WorktreeService);
    vi.spyOn(bed.git, "addWorktree").mockResolvedValueOnce("unknown");

    const failed = await service.create(input({ repoId, index: 1 }), kept);
    const next = await service.create(input({ repoId, index: 2 }), kept);

    expect(failed.status).toBe("failed");
    expect(next.path).toBe(`${WORKTREES}/fix-the-login-2`);
  });

  it("tells each task its worktree: the one made, one being made, or none made because the host stopped first", async () => {
    bed = await bootTaskCreation();
    const repoId = await addRepo(bed);
    const service = bed.module.get(WorktreeService);
    await service.create(input({ repoId, index: 1 }), kept);
    const listed = Promise.withResolvers<[]>();
    vi.spyOn(bed.git, "worktrees").mockReturnValueOnce(listed.promise);
    const making = service.create(input({ repoId, index: 2 }), kept);
    const keeping = Promise.withResolvers<undefined>();
    const notKept = service.create(
      input({ repoId, index: 3 }),
      () => keeping.promise,
    );
    const ids = [1, 2, 3, 4].map((index) => input({ repoId, index }).taskId);

    const states = await service.forTasks(ids);

    expect([...states.keys()]).toEqual(ids);
    expect([...states.values()]).toEqual([
      {
        status: "ready",
        path: `${WORKTREES}/fix-the-login`,
        branch: "ada/fix-the-login",
        failure: null,
      },
      { status: "creating", path: null, branch: null, failure: null },
      { status: "creating", path: null, branch: null, failure: null },
      { status: "failed", path: null, branch: null, failure: "interrupted" },
    ]);
    listed.resolve([]);
    await making;
    keeping.reject(new Error("disk full"));
    await expect(notKept).rejects.toThrow("disk full");
    const after = await service.forTasks(ids.slice(1, 3));
    expect([...after.values()].map((state) => state.status)).toEqual([
      "ready",
      "failed",
    ]);
  });

  it("makes nothing for a task that could not be kept", async () => {
    bed = await bootTaskCreation();
    const repoId = await addRepo(bed);

    await expect(
      bed.module
        .get(WorktreeService)
        .create(input({ repoId, index: 1 }), () =>
          Promise.reject(new Error("disk full")),
        ),
    ).rejects.toThrow("disk full");

    expect(bed.git.worktreesOf(ROOT)).toEqual([]);
  });

  it("names a worktree around a path git still holds, whose folder was deleted by hand, and leaves that entry locked", async () => {
    bed = await bootTaskCreation();
    const repoId = await addRepo(bed);
    const service = bed.module.get(WorktreeService);
    const first = await service.create(input({ repoId, index: 1 }), kept);
    const row = await bed.worktreeRows.getById(
      input({ repoId, index: 1 }).taskId,
    );
    if (row === null) {
      throw new Error("the first worktree was not written down");
    }
    await bed.worktreeRows.delete(row);
    bed.disk.dropFolder(`${WORKTREES}/fix-the-login`);
    bed.git.dropFolder(`${WORKTREES}/fix-the-login`);
    vi.spyOn(bed.git, "branches").mockResolvedValue(["main"]);
    const unlock = vi.spyOn(bed.git, "unlockWorktree");

    const next = await service.create(input({ repoId, index: 2 }), kept);

    expect(first.path).toBe(`${WORKTREES}/fix-the-login`);
    expect(next.path).toBe(`${WORKTREES}/fix-the-login-2`);
    expect(unlock).not.toHaveBeenCalled();
    expect(bed.git.worktreesOf(ROOT)).toContainEqual({
      path: `${WORKTREES}/fix-the-login`,
      branch: "ada/fix-the-login",
      lockReason: `verdikt:${input({ repoId, index: 1 }).taskId}`,
    });
  });

  it("names a worktree around the entries git holds in this repo's folder of worktrees, by its path or its real path, and no other", async () => {
    bed = await bootTaskCreation();
    const repoId = await addRepo(bed);
    const real = "/private/fake/home/Verdikt/worktrees/platform";
    vi.spyOn(bed.disk, "realPath").mockResolvedValue(real);
    const entry = { branch: "x", main: false, locked: null, prunable: false };
    vi.spyOn(bed.git, "worktrees").mockResolvedValue([
      { ...entry, path: `${real}/fix-the-login` },
      { ...entry, path: "/elsewhere/platform/fix-the-login-2" },
    ]);

    const made = await bed.module
      .get(WorktreeService)
      .create(input({ repoId, index: 1 }), kept);

    expect(made.path).toBe(`${WORKTREES}/fix-the-login-2`);
  });

  it("makes no worktree, as a failure of git, when git cannot list the repo's worktrees", async () => {
    bed = await bootTaskCreation();
    const repoId = await addRepo(bed);
    vi.spyOn(bed.git, "worktrees").mockResolvedValueOnce(null);
    const adder = vi.spyOn(bed.git, "addWorktree");

    const made = await bed.module
      .get(WorktreeService)
      .create(input({ repoId, index: 1 }), kept);

    expect(made).toMatchObject({ status: "failed", failure: "unknown" });
    expect(adder).not.toHaveBeenCalled();
  });

  it("marks failed, as interrupted, every worktree a stopped host left half made, when it starts", async () => {
    bed = await bootTaskCreation({ init: false });
    const repoId = await bed.seedRepo(ROOT);
    const repository = bed.module.get<symbol, WorktreeRepositoryPort>(
      WORKTREE_REPOSITORY,
    );
    const left = WorktreeAggregate.start({
      taskId: input({ repoId, index: 1 }).taskId,
      repoId,
      path: `${WORKTREES}/left`,
      branch: "ada/left",
      at: bed.clock.now(),
    });
    await repository.save(left);

    await bed.module.init();

    await expect(repository.getById(left.taskId)).resolves.toMatchObject({
      status: "failed",
      failure: "interrupted",
    });
  });

  it("starts even when the worktrees left half made cannot be read, and logs it", async () => {
    bed = await bootTaskCreation({ init: false });
    const repository = bed.module.get<symbol, WorktreeRepositoryPort>(
      WORKTREE_REPOSITORY,
    );
    vi.spyOn(repository, "findCreating").mockRejectedValue(new Error("boom"));

    await bed.module.init();

    expect(bed.logger.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          message:
            "the worktrees a stopped host left half made could not be marked",
        }),
      ]),
    );
  });

  it("gives the place of a ready worktree, its folder and its repo, and none for a worktree not ready or unknown", async () => {
    bed = await bootTaskCreation();
    const repoId = await addRepo(bed);
    const service = bed.module.get(WorktreeService);
    await service.create(input({ repoId, index: 1 }), kept);
    vi.spyOn(bed.git, "addWorktree").mockResolvedValueOnce("unknown");
    await service.create(input({ repoId, index: 2, title: "Other" }), kept);

    const places = await Promise.all(
      [1, 2, 3].map((index) =>
        service.placeOf(input({ repoId, index }).taskId),
      ),
    );

    expect(places).toEqual([
      { path: `${WORKTREES}/fix-the-login`, repoId },
      null,
      null,
    ]);
  });

  describe("the entries of a task folder", () => {
    const REQUEST = { extensions: [".md", ".html"], headBytes: 4096 };

    it("are the files of a ready worktree's task folder with a wanted extension, whatever its case, the initial prompt marked", async () => {
      bed = await bootTaskCreation();
      const repoId = await addRepo(bed);
      const service = bed.module.get(WorktreeService);
      const task = input({ repoId, index: 1 });
      await service.create(task, kept);
      bed.disk.writeFile({
        path: `${WORKTREES}/fix-the-login/.verdikt/tasks/fix-the-login/plan.md`,
        content: "# Plan",
      });
      bed.disk.writeFile({
        path: `${WORKTREES}/fix-the-login/.verdikt/tasks/fix-the-login/page.HTML`,
        content: "<title>Page</title>",
      });
      bed.disk.writeFile({
        path: `${WORKTREES}/fix-the-login/.verdikt/tasks/fix-the-login/notes.txt`,
        content: "notes",
      });

      const entries = await service.readTaskFolder(task.taskId, REQUEST);

      expect(
        entries.map((entry) => [
          entry.name,
          entry.path,
          entry.head,
          entry.initialPrompt,
        ]),
      ).toEqual([
        [
          "page.HTML",
          ".verdikt/tasks/fix-the-login/page.HTML",
          "<title>Page</title>",
          false,
        ],
        ["plan.md", ".verdikt/tasks/fix-the-login/plan.md", "# Plan", false],
        [
          "task.md",
          ".verdikt/tasks/fix-the-login/task.md",
          "Fix the login",
          true,
        ],
      ]);
    });

    it("are none for a worktree that failed, or a task that has none", async () => {
      bed = await bootTaskCreation();
      const repoId = await addRepo(bed);
      const service = bed.module.get(WorktreeService);
      vi.spyOn(bed.git, "addWorktree").mockResolvedValueOnce("unknown");
      const failed = input({ repoId, index: 1 });
      await service.create(failed, kept);

      await expect(
        service.readTaskFolder(failed.taskId, REQUEST),
      ).resolves.toEqual([]);
      await expect(
        service.readTaskFolder(input({ repoId, index: 2 }).taskId, REQUEST),
      ).resolves.toEqual([]);
    });
  });

  describe("a file of a ready worktree", () => {
    const WORKTREE = `${WORKTREES}/fix-the-login`;
    const REQUEST = { maxBytes: 1024, sniffBytes: 4 };

    async function ready(): Promise<{
      service: WorktreeService;
      taskId: string;
    }> {
      bed = await bootTaskCreation();
      const repoId = await addRepo(bed);
      const service = bed.module.get(WorktreeService);
      const task = input({ repoId, index: 1 });
      await service.create(task, kept);
      bed.disk.writeFile({ path: `${WORKTREE}/src/app.ts`, content: "app" });
      return { service, taskId: task.taskId };
    }

    it("is read by its path relative to the worktree, normalised", async () => {
      const { service, taskId } = await ready();

      await expect(
        service.readFile(taskId, { path: "./src//app.ts", ...REQUEST }),
      ).resolves.toMatchObject({
        path: "src/app.ts",
        size: 3,
        complete: true,
        bytes: new TextEncoder().encode("app"),
      });
    });

    it("is read as a document by its name in the task folder", async () => {
      const { service, taskId } = await ready();

      await expect(
        service.readFile(taskId, { document: "task.md", ...REQUEST }),
      ).resolves.toMatchObject({
        path: ".verdikt/tasks/fix-the-login/task.md",
        bytes: new TextEncoder().encode("Fix the login"),
      });
      await expect(
        service.readFile(taskId, { document: "../../src/app.ts", ...REQUEST }),
      ).resolves.toBeNull();
    });

    it("is none when its path leaves the worktree, as when it does not exist", async () => {
      const { service, taskId } = await ready();
      bed.disk.writeFile({ path: `${WORKTREES}/secret.md`, content: "x" });

      for (const path of ["../secret.md", "/etc/passwd", "src/gone.ts"]) {
        await expect(
          service.readFile(taskId, { path, ...REQUEST }),
        ).resolves.toBeNull();
      }
    });

    it("gives the head of each path asked for, in order, none for a refused one", async () => {
      const { service, taskId } = await ready();

      await expect(
        service.probeFiles(taskId, {
          paths: ["../secret.md", "src/app.ts", "gone.ts", "./src/app.ts"],
          sniffBytes: 2,
        }),
      ).resolves.toEqual([
        null,
        new TextEncoder().encode("ap"),
        null,
        new TextEncoder().encode("ap"),
      ]);
    });

    it("is located by a relative or an absolute path, and known as a task document only as a direct child of the task folder", async () => {
      const { service, taskId } = await ready();
      bed.disk.writeFile({
        path: `${WORKTREE}/.verdikt/tasks/fix-the-login/notes/deep.md`,
        content: "deep",
      });

      await expect(
        service.locateFile(taskId, { path: "./src//app.ts" }),
      ).resolves.toEqual({ path: "src/app.ts", taskDocument: false });
      await expect(
        service.locateFile(taskId, { absolutePath: `${WORKTREE}/src/app.ts` }),
      ).resolves.toEqual({ path: "src/app.ts", taskDocument: false });
      await expect(
        service.locateFile(taskId, {
          absolutePath: `${WORKTREE}/.verdikt/tasks/fix-the-login/task.md`,
        }),
      ).resolves.toEqual({
        path: ".verdikt/tasks/fix-the-login/task.md",
        taskDocument: true,
      });
      await expect(
        service.locateFile(taskId, {
          path: ".verdikt/tasks/fix-the-login/notes/deep.md",
        }),
      ).resolves.toEqual({
        path: ".verdikt/tasks/fix-the-login/notes/deep.md",
        taskDocument: false,
      });
    });

    it("is located nowhere when it leaves the worktree or does not exist", async () => {
      const { service, taskId } = await ready();
      bed.disk.writeFile({ path: `${WORKTREES}/secret.md`, content: "x" });

      for (const path of ["../secret.md", "src/gone.ts", ""]) {
        await expect(service.locateFile(taskId, { path })).resolves.toBeNull();
      }
      for (const absolutePath of [
        `${WORKTREES}/secret.md`,
        `${WORKTREE}/../secret.md`,
        `${WORKTREE}/src/app.ts\0`,
        "src/app.ts",
      ]) {
        await expect(
          service.locateFile(taskId, { absolutePath }),
        ).resolves.toBeNull();
      }
    });

    it("is located by a relative path only, never by an absolute one", async () => {
      const { service, taskId } = await ready();

      await expect(
        service.locateFile(taskId, { path: `${WORKTREE}/src/app.ts` }),
      ).resolves.toBeNull();
    });

    it("is none for a task without a worktree, or whose worktree failed", async () => {
      bed = await bootTaskCreation();
      const repoId = await addRepo(bed);
      const service = bed.module.get(WorktreeService);
      vi.spyOn(bed.git, "addWorktree").mockResolvedValueOnce("unknown");
      const failed = input({ repoId, index: 1 });
      await service.create(failed, kept);

      for (const taskId of [
        failed.taskId,
        input({ repoId, index: 2 }).taskId,
      ]) {
        await expect(
          service.readFile(taskId, { path: "task.md", ...REQUEST }),
        ).resolves.toBeNull();
        await expect(
          service.probeFiles(taskId, { paths: ["a", "b"], sniffBytes: 2 }),
        ).resolves.toEqual([null, null]);
        await expect(
          service.locateFile(taskId, {
            absolutePath: `${WORKTREES}/fix-the-login/task.md`,
          }),
        ).resolves.toBeNull();
      }
    });
  });

  describe("the watch of a task folder", () => {
    const FOLDER = `${WORKTREES}/fix-the-login/.verdikt/tasks/fix-the-login`;

    it("watches only the task folder of a ready worktree, for the wanted extensions whatever their case", async () => {
      bed = await bootTaskCreation();
      const repoId = await addRepo(bed);
      const service = bed.module.get(WorktreeService);
      const made = input({ repoId, index: 1 });
      await service.create(made, kept);
      const signals: string[] = [];

      const watch = await service.watchTaskFolder(made.taskId, {
        extensions: [".md", ".HTML"],
        onSignal: (signal) => signals.push(signal),
      });
      bed.watcher.write(`${FOLDER}/plan.MD`);
      bed.watcher.write(`${FOLDER}/page.html`);
      bed.watcher.write(`${FOLDER}/notes.txt`);
      bed.watcher.write(`${WORKTREES}/fix-the-login/README.md`);

      expect(watch).not.toBeNull();
      expect(bed.watcher.watched).toEqual([FOLDER]);
      expect(signals).toEqual(["changed", "changed"]);
    });

    it("watches nothing for a worktree not ready, an unknown task, or a task folder that is gone", async () => {
      bed = await bootTaskCreation();
      const repoId = await addRepo(bed);
      const service = bed.module.get(WorktreeService);
      vi.spyOn(bed.git, "addWorktree").mockResolvedValueOnce("unknown");
      const failed = input({ repoId, index: 1 });
      await service.create(failed, kept);
      const ready = input({ repoId, index: 2, title: "Fix the login" });
      await service.create(ready, kept);
      bed.disk.files.clear();
      const request = { extensions: [".md"], onSignal: () => undefined };

      await expect(
        service.watchTaskFolder(failed.taskId, request),
      ).resolves.toBeNull();
      await expect(
        service.watchTaskFolder(input({ repoId, index: 3 }).taskId, request),
      ).resolves.toBeNull();
      await expect(
        service.watchTaskFolder(ready.taskId, request),
      ).resolves.toBeNull();
      expect(bed.watcher.watched).toEqual([]);
    });
  });

  describe("the files of a worktree", () => {
    it("lists the files of a ready worktree, at most fifty thousand, with its task folder", async () => {
      bed = await bootTaskCreation();
      const repoId = await addRepo(bed);
      const service = bed.module.get(WorktreeService);
      const made = input({ repoId, index: 1 });
      await service.create(made, kept);
      bed.files.plant(`${WORKTREES}/fix-the-login`, ["src/a.ts", "README.md"]);

      await expect(service.listFiles(made.taskId)).resolves.toEqual({
        files: ["README.md", "src/a.ts"],
        truncated: false,
      });
      expect(bed.files.calls).toEqual([
        {
          taskId: made.taskId,
          worktree: `${WORKTREES}/fix-the-login`,
          slug: "fix-the-login",
          maxFiles: 50_000,
        },
      ]);
    });

    it("lists nothing for a worktree not ready or an unknown task", async () => {
      bed = await bootTaskCreation();
      const repoId = await addRepo(bed);
      const service = bed.module.get(WorktreeService);
      vi.spyOn(bed.git, "addWorktree").mockResolvedValueOnce("unknown");
      const failed = input({ repoId, index: 1 });
      await service.create(failed, kept);

      await expect(service.listFiles(failed.taskId)).resolves.toBeNull();
      await expect(
        service.listFiles(input({ repoId, index: 2 }).taskId),
      ).resolves.toBeNull();
      expect(bed.files.calls).toEqual([]);
    });
  });

  describe("the first name", () => {
    it("comes from the user's git name in the repo", async () => {
      bed = await bootTaskCreation();
      bed.git.addRepository({ root: ROOT, userName: "Grace Hopper" });

      await expect(
        bed.module.get(WorktreeService).firstName(ROOT),
      ).resolves.toBe("grace");
    });

    it("comes from the name on this device when git has none, or fails", async () => {
      bed = await bootTaskCreation();
      bed.git.addRepository({ root: ROOT, userName: null });
      bed.disk.userName = "jdoe";
      const service = bed.module.get(WorktreeService);

      await expect(service.firstName(ROOT)).resolves.toBe("jdoe");
      vi.spyOn(bed.git, "userName").mockRejectedValue(new Error("boom"));
      await expect(service.firstName(ROOT)).resolves.toBe("jdoe");
    });

    it("waits one second at most for git", async () => {
      bed = await bootTaskCreation();
      bed.disk.userName = "jdoe";
      vi.spyOn(bed.git, "userName").mockReturnValue(
        new Promise<string | null>(() => undefined),
      );
      vi.useFakeTimers();

      const firstName = bed.module.get(WorktreeService).firstName(ROOT);
      await vi.advanceTimersByTimeAsync(1000);

      await expect(firstName).resolves.toBe("jdoe");
    });
  });
});
