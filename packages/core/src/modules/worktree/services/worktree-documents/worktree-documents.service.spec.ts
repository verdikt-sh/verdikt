import { join } from "node:path";

import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const ROOT = "/code/platform";
const PATH = "/fake/home/Verdikt/worktrees/platform/fix-the-login";
const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const TASK_FOLDER = ".verdikt/tasks/fix-the-login";

function kept(): Promise<void> {
  return Promise.resolve();
}

describe("WorktreeService, on the kept documents of a task", () => {
  let bed: TaskCreationBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function made(): Promise<WorktreeService> {
    bed = await bootTaskCreation();
    const { id: repoId } = await bed.addRepo({
      root: ROOT,
      userName: "Ada Lovelace",
    });
    const service = bed.module.get(WorktreeService);
    const view = await service.create(
      {
        taskId: TASK,
        repoId,
        repoRoot: ROOT,
        repoName: "platform",
        title: "Fix the login",
        prompt: "Fix the login",
      },
      kept,
    );
    expect(view.path).toBe(PATH);
    bed.disk.writeFile({ path: join(PATH, "docs/notes.md"), content: "Notes" });
    return service;
  }

  it("keeps and puts back nothing for a task with no ready worktree", async () => {
    const service = await made();

    await expect(
      service.keepDocuments({ taskId: "no-task", paths: ["docs/notes.md"] }),
    ).resolves.toBeNull();
    await expect(service.keptDocuments("no-task")).resolves.toBeNull();
    await expect(service.putBackDocuments("no-task")).resolves.toBeNull();
  });

  it("copies the paths of the worktree it is given, as they are", async () => {
    const service = await made();

    await expect(
      service.keepDocuments({
        taskId: TASK,
        paths: [TASK_FOLDER, "docs/notes.md", "../platform/secret.md"],
      }),
    ).resolves.toEqual({
      kept: [`${TASK_FOLDER}/task.md`, "docs/notes.md"],
      skipped: [{ path: "../platform/secret.md", reason: "outside" }],
    });
    await expect(service.keptDocuments(TASK)).resolves.toEqual([
      `${TASK_FOLDER}/task.md`,
      "docs/notes.md",
    ]);
  });

  it("reads the kept copy, with its task folder, once the worktree is removed", async () => {
    const service = await made();
    await service.keepDocuments({
      taskId: TASK,
      paths: [TASK_FOLDER, "docs/notes.md"],
    });
    bed.disk.dropFolder(PATH);

    await expect(service.keptFiles(TASK)).resolves.toEqual({
      taskFolder: TASK_FOLDER,
      paths: [`${TASK_FOLDER}/task.md`, "docs/notes.md"],
    });
    await expect(
      service.readKeptDocument({
        taskId: TASK,
        path: "docs/notes.md",
        maxBytes: 100,
      }),
    ).resolves.toEqual(new TextEncoder().encode("Notes"));
    await expect(service.keptFiles("no-task")).resolves.toBeNull();
  });

  it("keeps the copy once the worktree is removed, and puts it back in the recreated one", async () => {
    const service = await made();
    await service.keepDocuments({ taskId: TASK, paths: [TASK_FOLDER] });

    await expect(
      service.remove({
        taskId: TASK,
        repoRoot: ROOT,
        discardUncommitted: true,
      }),
    ).resolves.toMatchObject({ git: "unregistered", stopped: null });
    bed.disk.dropFolder(PATH);

    await expect(service.keptDocuments(TASK)).resolves.toEqual([
      `${TASK_FOLDER}/task.md`,
    ]);
    await expect(
      service.recreate({ taskId: TASK, repoRoot: ROOT, branch: "kept" }),
    ).resolves.toMatchObject({ kind: "recreated" });
    await expect(service.putBackDocuments(TASK)).resolves.toEqual({
      putBack: [`${TASK_FOLDER}/task.md`],
      alreadyThere: [],
      failed: [],
    });
    expect(bed.disk.files.get(join(PATH, TASK_FOLDER, "task.md"))).toBe(
      "Fix the login",
    );
  });

  it.each([
    [
      "keeps",
      (service: WorktreeService) =>
        service.keepDocuments({ taskId: TASK, paths: ["docs/notes.md"] }),
    ],
    ["puts back", (service: WorktreeService) => service.putBackDocuments(TASK)],
  ])("%s only once a removal of the same repo is over", async (_, work) => {
    const service = await made();
    const gate = Promise.withResolvers<undefined>();
    const remover = vi
      .spyOn(bed.git, "removeWorktree")
      .mockImplementationOnce(async (input) => {
        await gate.promise;
        return bed.git.removeWorktree(input);
      });
    const keeps = vi.spyOn(bed.disk, "keepDocuments");
    const putsBack = vi.spyOn(bed.disk, "putBackDocuments");

    const removal = service.remove({
      taskId: TASK,
      repoRoot: ROOT,
      discardUncommitted: true,
    });
    const documents = work(service);
    await vi.waitFor(() => {
      expect(remover).toHaveBeenCalledTimes(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(keeps).not.toHaveBeenCalled();
    expect(putsBack).not.toHaveBeenCalled();
    gate.resolve(undefined);

    await expect(removal).resolves.toMatchObject({ git: "unregistered" });
    await documents;
    expect(keeps.mock.calls.length + putsBack.mock.calls.length).toBe(1);
  });
});
