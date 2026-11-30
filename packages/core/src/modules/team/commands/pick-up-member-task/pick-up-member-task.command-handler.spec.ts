import {
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import {
  type TaskResponseDto,
  TaskService,
} from "@repo/core/modules/task/task.service";
import { PickUpMemberTaskCommand } from "@repo/core/modules/team/commands/pick-up-member-task/pick-up-member-task.command";
import {
  fakeLockedCopiesDiskOf,
  realDisks,
} from "@repo/core/test-utils/task-creation-testing";
import {
  bootTeam,
  connectTeam,
  pullTheirs,
  shelveTheirDocument,
  type TeamBed,
  theirDocument,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const PLAN = "# Their plan\n\nShip the sync.\n";

const READ_ONLY = 0o444;

const PERMISSIONS = 0o777;

function pickUp(
  bed: TeamBed,
  {
    repoId,
    taskId = theirTaskId(1),
  }: { repoId: string | null; taskId?: string },
): Promise<TaskResponseDto> {
  return bed.commands.execute(new PickUpMemberTaskCommand({ taskId, repoId }));
}

async function listedIds(bed: TeamBed): Promise<string[]> {
  const tasks = await bed.module.get(TaskService).pickedUp();
  return tasks.map(({ taskId }) => taskId);
}

describe("PickUpMemberTaskCommand", () => {
  let directory: string;
  let bed: TeamBed;

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function booted(
    overrides: Parameters<typeof bootTeam>[0]["overrides"] = [],
  ): Promise<void> {
    directory = await realpath(
      await mkdtemp(join(tmpdir(), "verdikt-pick-up-")),
    );
    bed = await bootTeam({ directory, overrides });
    await connectTeam(bed);
  }

  async function repoIdOf(
    root = "/code/platform",
    originUrl: string | null = null,
  ) {
    const repo = await bed.addRepo({ root, originUrl });
    return repo.id;
  }

  it("lists their task under its own id, picked up from them, with a worktree that copies the documents of its task folder", async () => {
    await booted();
    const repoId = await repoIdOf();
    const plan = await shelveTheirDocument(bed, {
      index: 1,
      text: PLAN,
      path: ".verdikt/tasks/ship-the-sync/plan.md",
    });
    await pullTheirs(bed, { tasks: [theirTask(1)], documents: [plan] });

    await expect(pickUp(bed, { repoId })).resolves.toMatchObject({
      id: theirTaskId(1),
      title: "Their task 1",
      pickedUp: { memberName: "Grace" },
      worktree: { status: "ready" },
    });

    await expect(listedIds(bed)).resolves.toEqual([theirTaskId(1)]);
    const [write] = fakeLockedCopiesDiskOf(bed.module).writes;
    expect(
      write?.content.files.map(({ path, content }) => ({
        path,
        text: new TextDecoder().decode(content),
      })),
    ).toEqual([{ path: "plan.md", text: PLAN }]);
    expect(write?.content.folder).toBe(basename(write?.worktreePath ?? ""));
  });

  it("names its worktree after their task folder, so the documents keep their paths when they renamed the task", async () => {
    await booted();
    const repoId = await repoIdOf();
    const plan = await shelveTheirDocument(bed, {
      index: 1,
      text: PLAN,
      path: ".verdikt/tasks/ship-the-sync/plan.md",
    });
    await pullTheirs(bed, { tasks: [theirTask(1)], documents: [plan] });

    const task = await pickUp(bed, { repoId });

    expect(basename(task.worktree.path ?? "")).toBe("ship-the-sync");
  });

  it("copies no document outside the task folder", async () => {
    await booted();
    const repoId = await repoIdOf();
    await pullTheirs(bed, {
      tasks: [theirTask(1)],
      documents: [theirDocument(1, { path: "docs/notes.md" })],
    });

    await pickUp(bed, { repoId });

    expect(
      fakeLockedCopiesDiskOf(bed.module).writes.map(({ content }) => ({
        files: content.files,
        kept: content.kept,
      })),
    ).toEqual([{ files: [], kept: [] }]);
  });

  it("finds the repository by its remote before its name", async () => {
    await booted();
    await repoIdOf("/code/verdikt");
    const root = "/code/fork";
    await repoIdOf(root, "git@github.com:verdikt-sh/verdikt.git");
    await pullTheirs(bed, {
      tasks: [theirTask(1, { repoRemote: "github.com/verdikt-sh/verdikt" })],
    });

    await expect(pickUp(bed, { repoId: null })).resolves.toMatchObject({
      repoName: basename(root),
    });
  });

  it("finds the repository by its name when no remote matches", async () => {
    await booted();
    const root = "/code/verdikt";
    await repoIdOf(root);
    await pullTheirs(bed, { tasks: [theirTask(1)] });

    await expect(pickUp(bed, { repoId: null })).resolves.toMatchObject({
      repoName: basename(root),
    });
  });

  it("refuses with TEAM.PICK_UP_REPO_UNKNOWN when no repository matches, and picks up nothing", async () => {
    await booted();
    await repoIdOf();
    await pullTheirs(bed, { tasks: [theirTask(1)] });

    await expect(pickUp(bed, { repoId: null })).rejects.toMatchObject({
      code: "TEAM.PICK_UP_REPO_UNKNOWN",
    });

    await expect(listedIds(bed)).resolves.toEqual([]);
  });

  it("refuses with TEAM.MEMBER_TASK_GONE a task no longer on this Mac", async () => {
    await booted();
    const repoId = await repoIdOf();

    await expect(
      pickUp(bed, { repoId, taskId: theirTaskId(9) }),
    ).rejects.toMatchObject({ code: "TEAM.MEMBER_TASK_GONE" });

    await expect(listedIds(bed)).resolves.toEqual([]);
  });

  it("refuses with TEAM.MEMBER_TASK_GONE a task its member archived", async () => {
    await booted();
    const repoId = await repoIdOf();
    bed.clock.set(new Date("2026-11-10T09:00:00.000Z"));
    await pullTheirs(bed, {
      tasks: [theirTask(1, { archivedAt: "2026-11-03T09:00:00.000Z" })],
    });

    await expect(pickUp(bed, { repoId })).rejects.toMatchObject({
      code: "TEAM.MEMBER_TASK_GONE",
    });

    await expect(listedIds(bed)).resolves.toEqual([]);
  });

  it("refuses to pick up the same task twice", async () => {
    await booted();
    const repoId = await repoIdOf();
    await pullTheirs(bed, { tasks: [theirTask(1)] });
    await pickUp(bed, { repoId });

    await expect(pickUp(bed, { repoId })).rejects.toThrow(/already/u);

    await expect(listedIds(bed)).resolves.toEqual([theirTaskId(1)]);
  });

  it("puts the read only copies in the task folder of the worktree before it is ready", async () => {
    await booted(realDisks(join(tmpdir(), "verdikt-unused-kept-documents")));
    const repoId = await repoIdOf();
    const plan = await shelveTheirDocument(bed, {
      index: 1,
      text: PLAN,
      path: ".verdikt/tasks/ship-the-sync/plan.md",
    });
    await pullTheirs(bed, { tasks: [theirTask(1)], documents: [plan] });

    const picked = await pickUp(bed, { repoId });

    const path = picked.worktree?.path ?? "";
    const folder = join(path, ".verdikt", "tasks", basename(path));
    await expect(readdir(folder)).resolves.toEqual(["plan.md"]);
    const copy = join(folder, "plan.md");
    await expect(readFile(copy, "utf8")).resolves.toBe(PLAN);
    expect((await stat(copy)).mode & PERMISSIONS).toBe(READ_ONLY);
    await expect(
      readFile(join(path, ".verdikt", "tasks", ".gitignore"), "utf8"),
    ).resolves.toBe("*\n");
    await rm(path, { recursive: true, force: true });
  });
});
