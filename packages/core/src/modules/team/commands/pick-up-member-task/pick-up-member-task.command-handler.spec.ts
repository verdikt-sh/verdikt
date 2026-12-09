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

import { ofType } from "@nestjs/cqrs";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import type { ScriptName } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskRelaunchAskedEvent } from "@repo/core/modules/task/domain/task/task-relaunch-asked.event";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import {
  type TaskResponseDto,
  TaskService,
} from "@repo/core/modules/task/task.service";
import { PickUpMemberTaskCommand } from "@repo/core/modules/team/commands/pick-up-member-task/pick-up-member-task.command";
import { PutDownMemberTaskCommand } from "@repo/core/modules/team/commands/put-down-member-task/put-down-member-task.command";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  type FakeScripts,
  fakeScriptsOf,
  settledScript,
} from "@repo/core/test-utils/script-testing";
import {
  fakeLockedCopiesDiskOf,
  realDisks,
} from "@repo/core/test-utils/task-creation-testing";
import {
  bootTeam,
  connectTeam,
  listedTasks,
  pullTheirs,
  shelveTheirDocument,
  startTheirSession,
  type TeamBed,
  THEIR_SESSION,
  theirDocument,
  theirTask,
  theirTaskId,
  turnTheirTask,
} from "@repo/core/test-utils/team-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const PLAN = "# Their plan\n\nShip the sync.\n";

const LAUNCH = "#!/bin/sh\npnpm dev &\n";

const TEARDOWN = "#!/bin/sh\ndocker compose down\n";

const READ_ONLY = 0o444;

const PERMISSIONS = 0o777;

function inTheirFolder(index: number): Record<string, unknown> {
  return theirDocument(index, {
    taskId: theirTaskId(index),
    path: ".verdikt/tasks/ship-the-sync/plan.md",
  });
}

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

  async function bootedWithScripts(): Promise<FakeScripts> {
    directory = await realpath(
      await mkdtemp(join(tmpdir(), "verdikt-pick-up-")),
    );
    bed = await bootTeam({ directory, imports: [CoreScriptModule] });
    await connectTeam(bed);
    return fakeScriptsOf(bed.module);
  }

  function settled(
    script: ScriptName,
    statuses: string[],
  ): ReturnType<typeof settledScript> {
    return settledScript(bed.module, {
      taskId: theirTaskId(1),
      script,
      statuses,
    });
  }

  async function pickedUpWithScripts(
    scripts: FakeScripts,
  ): Promise<{ worktree: string; repoId: string }> {
    const repoId = await repoIdOf();
    await pullTheirs(bed, { tasks: [theirTask(1)] });
    const task = await pickUp(bed, { repoId });
    const worktree = task.worktree.path ?? "";
    await settled("launch", ["absent"]);
    scripts.scripts.write(`${worktree}/.verdikt/launch.sh`, LAUNCH);
    scripts.scripts.write(`${worktree}/.verdikt/teardown.sh`, TEARDOWN);
    return { worktree, repoId };
  }

  async function stateListed(): Promise<string | undefined> {
    const tasks = await listedTasks(bed);
    return tasks.find(({ id }) => id === theirTaskId(1))?.state;
  }

  async function sessionsOf() {
    const sessions = await bed.module
      .get(SessionService)
      .forTasks([theirTaskId(1)]);
    return sessions
      .get(theirTaskId(1))
      ?.map(({ id, state }) => ({ id, state }));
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

  it("copies their documents into their task folder, and locks the sessions to it, when the worktree's own folder takes a suffix", async () => {
    await booted();
    const repoId = await repoIdOf();
    await pullTheirs(bed, {
      tasks: [theirTask(1), theirTask(2)],
      documents: [inTheirFolder(1), inTheirFolder(2)],
    });
    await pickUp(bed, { repoId });

    const second = await pickUp(bed, { repoId, taskId: theirTaskId(2) });

    const path = second.worktree.path ?? "";
    expect(basename(path)).toBe("ship-the-sync-2");
    expect(fakeLockedCopiesDiskOf(bed.module).writes[1]).toMatchObject({
      worktreePath: path,
      content: { folder: "ship-the-sync" },
    });
    await expect(
      bed.module.get(TaskService).lockOf(theirTaskId(2)),
    ).resolves.toEqual({
      kind: "folder",
      folder: join(path, ".verdikt", "tasks", "ship-the-sync"),
    });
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

  it("refuses with TEAM.MEMBER_TASK_GONE a task no longer on this device", async () => {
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

  it("picks up again a task I put down, in the same worktree with its sessions, its copies and title as they are now", async () => {
    await booted();
    const repoId = await repoIdOf();
    const shelve = (text: string) =>
      shelveTheirDocument(bed, {
        index: 1,
        text,
        path: ".verdikt/tasks/ship-the-sync/plan.md",
      });
    await pullTheirs(bed, {
      tasks: [theirTask(1)],
      documents: [await shelve(PLAN)],
    });
    const first = await pickUp(bed, { repoId });
    await startTheirSession(bed);
    await bed.commands.execute(
      new PutDownMemberTaskCommand({ taskId: theirTaskId(1) }),
    );
    const written = fakeLockedCopiesDiskOf(bed.module).writes.length;
    await pullTheirs(bed, {
      tasks: [
        theirTask(1, {
          title: "Ship the sync, take two",
          updatedAt: "2026-11-05T09:00:00.000Z",
        }),
      ],
      documents: [
        {
          ...(await shelve("# A new plan\n")),
          updatedAt: "2026-11-05T09:00:00.000Z",
        },
      ],
    });

    const again = await pickUp(bed, { repoId });

    expect(again).toMatchObject({
      id: theirTaskId(1),
      title: "Ship the sync, take two",
      pickedUp: { memberName: "Grace" },
      worktree: { status: "ready", path: first.worktree.path },
      sessions: [{ id: THEIR_SESSION, state: "off" }],
    });
    await expect(listedIds(bed)).resolves.toEqual([theirTaskId(1)]);
    const writes = fakeLockedCopiesDiskOf(bed.module).writes.slice(written);
    expect(
      writes.map(({ worktreePath, content }) => ({
        worktreePath,
        folder: content.folder,
        texts: content.files.map(({ content: bytes }) =>
          new TextDecoder().decode(bytes),
        ),
      })),
    ).toEqual([
      {
        worktreePath: first.worktree.path,
        folder: "ship-the-sync",
        texts: ["# A new plan\n"],
      },
    ]);
  });

  it("removes the copies of the folder a task leaves when I pick it up again into its task folder", async () => {
    await booted();
    const repoId = await repoIdOf();
    await pullTheirs(bed, { tasks: [theirTask(1)] });
    const first = await pickUp(bed, { repoId });
    const path = first.worktree.path ?? "";
    const disk = fakeLockedCopiesDiskOf(bed.module);
    await disk.write({
      worktreePath: path,
      content: {
        folder: basename(path),
        files: [{ path: "plan.md", content: new TextEncoder().encode("old") }],
        kept: [],
      },
    });
    await bed.commands.execute(
      new PutDownMemberTaskCommand({ taskId: theirTaskId(1) }),
    );
    await pullTheirs(bed, {
      tasks: [theirTask(1)],
      documents: [
        await shelveTheirDocument(bed, {
          index: 1,
          text: PLAN,
          path: ".verdikt/tasks/their-own-folder/plan.md",
        }),
      ],
    });

    await pickUp(bed, { repoId });

    expect(Object.keys(disk.shown(path)).toSorted()).toEqual([
      ".gitignore",
      "their-own-folder/",
      "their-own-folder/plan.md",
    ]);
  });

  it("leaves a task put down, and lets me pick it up again, when its copies cannot be written as I pick it up again", async () => {
    await booted();
    const repoId = await repoIdOf();
    await pullTheirs(bed, { tasks: [theirTask(1)] });
    const first = await pickUp(bed, { repoId });
    await bed.commands.execute(
      new PutDownMemberTaskCommand({ taskId: theirTaskId(1) }),
    );
    vi.spyOn(fakeLockedCopiesDiskOf(bed.module), "write").mockRejectedValueOnce(
      new Error("the disk is full"),
    );

    await expect(pickUp(bed, { repoId })).rejects.toThrow(/disk is full/u);

    await expect(listedIds(bed)).resolves.toEqual([]);
    await expect(pickUp(bed, { repoId })).resolves.toMatchObject({
      id: theirTaskId(1),
      worktree: { status: "ready", path: first.worktree.path },
    });
    await expect(listedIds(bed)).resolves.toEqual([theirTaskId(1)]);
  });

  it("refuses with TASK.PICKED_UP_WORKTREE_NOT_READY to pick up again a task whose worktree is not ready, and leaves it put down", async () => {
    await booted();
    const repoId = await repoIdOf();
    await pullTheirs(bed, { tasks: [theirTask(1)] });
    await pickUp(bed, { repoId });
    await bed.commands.execute(
      new PutDownMemberTaskCommand({ taskId: theirTaskId(1) }),
    );
    const written = fakeLockedCopiesDiskOf(bed.module).writes.length;
    vi.spyOn(bed.module.get(WorktreeService), "placeOf").mockResolvedValue(
      null,
    );

    await expect(pickUp(bed, { repoId })).rejects.toMatchObject({
      code: "TASK.PICKED_UP_WORKTREE_NOT_READY",
    });

    await expect(listedIds(bed)).resolves.toEqual([]);
    expect(fakeLockedCopiesDiskOf(bed.module).writes).toHaveLength(written);
  });

  describe("turned off and on like a task of mine", () => {
    it("turns off its sessions, stops the processes of its worktree and asks teardown, and lists it off", async () => {
      const scripts = await bootedWithScripts();
      const { worktree } = await pickedUpWithScripts(scripts);
      await startTheirSession(bed);
      const shell = await bed.module.get(ProcessService).start({
        owner: { kind: "worktree", id: theirTaskId(1) },
        command: "zsh",
        args: ["-l"],
        cwd: worktree,
      });

      await turnTheirTask(bed, { state: "off" });
      const asked = await settled("teardown", ["waiting"]);

      await expect(shell.exited).resolves.toMatchObject({ signal: "SIGTERM" });
      expect(asked.state.question).toMatchObject({ content: TEARDOWN });
      await expect(sessionsOf()).resolves.toEqual([
        { id: THEIR_SESSION, state: "off" },
      ]);
      await expect(stateListed()).resolves.toBe("off");
      await expect(
        bed.module.get(TaskService).stateOf(theirTaskId(1)),
      ).resolves.toBe("off");
    });

    it("asks launch again when turned back on, and lists it on", async () => {
      const scripts = await bootedWithScripts();
      await pickedUpWithScripts(scripts);
      await turnTheirTask(bed, { state: "off" });
      await settled("teardown", ["waiting"]);

      await turnTheirTask(bed, { state: "on" });
      const asked = await settled("launch", ["waiting"]);

      expect(asked.state.question).toMatchObject({ content: LAUNCH });
      await expect(stateListed()).resolves.toBe("on");
    });

    it("asks a relaunch when turned on while on, so stopped scripts run again", async () => {
      await bootedWithScripts();
      const repoId = await repoIdOf();
      await pullTheirs(bed, { tasks: [theirTask(1)] });
      await pickUp(bed, { repoId });
      const asked: string[] = [];
      bed.events
        .pipe(ofType(TaskRelaunchAskedEvent))
        .subscribe(({ taskId }) => asked.push(taskId));

      await turnTheirTask(bed, { state: "on" });

      expect(asked).toEqual([theirTaskId(1)]);
      await expect(stateListed()).resolves.toBe("on");
    });

    it("turns on and asks launch again when picked up again after I put it down", async () => {
      const scripts = await bootedWithScripts();
      const { repoId } = await pickedUpWithScripts(scripts);
      await bed.commands.execute(
        new PutDownMemberTaskCommand({ taskId: theirTaskId(1) }),
      );
      await settled("teardown", ["waiting"]);

      await pickUp(bed, { repoId });
      const asked = await settled("launch", ["waiting"]);

      expect(asked.state.question).toMatchObject({ content: LAUNCH });
      await expect(stateListed()).resolves.toBe("on");
    });

    it("turns nothing and runs no script once put down", async () => {
      const scripts = await bootedWithScripts();
      await pickedUpWithScripts(scripts);
      await bed.commands.execute(
        new PutDownMemberTaskCommand({ taskId: theirTaskId(1) }),
      );
      const turns: string[] = [];
      bed.events
        .pipe(ofType(TaskStateChangedEvent, TaskRelaunchAskedEvent))
        .subscribe(({ taskId }) => turns.push(taskId));
      const spawned = scripts.processes.spawned.length;

      await turnTheirTask(bed, { state: "off" });
      await turnTheirTask(bed, { state: "on" });

      expect(turns).toEqual([]);
      expect(scripts.processes.spawned).toHaveLength(spawned);
      await expect(
        bed.module.get(TaskService).stateOf(theirTaskId(1)),
      ).resolves.toBe("off");
    });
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
