import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EventBus, ofType } from "@nestjs/cqrs";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import { SessionService } from "@repo/core/modules/session/session.service";
import { PickedUpTaskChangedEvent } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task-changed.event";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import { TaskService } from "@repo/core/modules/task/task.service";
import { PickUpMemberTaskCommand } from "@repo/core/modules/team/commands/pick-up-member-task/pick-up-member-task.command";
import {
  type FakeScripts,
  fakeScriptsOf,
  settledScript,
} from "@repo/core/test-utils/script-testing";
import {
  bootTeam,
  connectTeam,
  listedTasks,
  pullTheirs,
  startTheirSession,
  type TeamBed,
  THEIR_SESSION,
  theirTask,
  theirTaskId,
  turnTheirTask,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LATER = "2026-11-04T09:00:00.000Z";
const ANOTHER_SESSION = "0190a3c2-7b1e-7c00-9000-000000000002";
const TEARDOWN = "#!/bin/sh\ndocker compose down\n";

describe("PickedUpStateService", () => {
  let directory: string;
  let bed: TeamBed;
  let scripts: FakeScripts;
  let worktree: string;

  beforeEach(async () => {
    directory = await realpath(
      await mkdtemp(join(tmpdir(), "verdikt-picked-up-state-")),
    );
    bed = await bootTeam({ directory, imports: [CoreScriptModule] });
    scripts = fakeScriptsOf(bed.module);
    await connectTeam(bed);
    const repo = await bed.addRepo({ root: "/code/platform" });
    await pullTheirs(bed, { tasks: [theirTask(1)] });
    const picked = await bed.commands.execute(
      new PickUpMemberTaskCommand({ taskId: theirTaskId(1), repoId: repo.id }),
    );
    worktree = picked.worktree.path ?? "";
    await settledScript(bed.module, {
      taskId: theirTaskId(1),
      script: "launch",
      statuses: ["absent"],
    });
    await startTheirSession(bed);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function listed(): Promise<unknown> {
    return (await listedTasks(bed)).map(({ id, state, pickedUp }) => ({
      id,
      state,
      pickedUp,
    }));
  }

  async function sessionStates(): Promise<unknown> {
    const sessions = await bed.module
      .get(SessionService)
      .forTasks([theirTaskId(1)]);
    return sessions.get(theirTaskId(1))?.map(({ state }) => state);
  }

  async function archiveTheirs(): Promise<void> {
    await pullTheirs(bed, {
      tasks: [
        theirTask(1, {
          archivedAt: new Date().toISOString(),
          updatedAt: LATER,
        }),
      ],
    });
    await vi.waitFor(() =>
      expect(listed()).resolves.toMatchObject([
        { pickedUp: { memberTaskState: "archived" } },
      ]),
    );
  }

  it("lists a picked-up task on, with its member's task on", async () => {
    await expect(listed()).resolves.toEqual([
      {
        id: theirTaskId(1),
        state: "on",
        pickedUp: { memberName: "Grace", memberTaskState: "on" },
      },
    ]);
  });

  it("shows that its member turned their task off, and still lets me work on it", async () => {
    await pullTheirs(bed, {
      tasks: [theirTask(1, { state: "off", updatedAt: LATER })],
    });

    await vi.waitFor(() =>
      expect(listed()).resolves.toEqual([
        {
          id: theirTaskId(1),
          state: "on",
          pickedUp: { memberName: "Grace", memberTaskState: "off" },
        },
      ]),
    );
    await expect(
      bed.module.get(TaskService).lockOf(theirTaskId(1)),
    ).resolves.toMatchObject({ kind: "folder" });
  });

  it("turns the task off and its sessions off when its member archives it, keeps the sessions, and refuses to start one with SESSION.MEMBER_TASK_GONE", async () => {
    await bed.module.get(SessionService).turn(THEIR_SESSION, "on");

    await pullTheirs(bed, {
      tasks: [
        theirTask(1, {
          archivedAt: new Date().toISOString(),
          updatedAt: LATER,
        }),
      ],
    });

    await vi.waitFor(() =>
      expect(listed()).resolves.toEqual([
        {
          id: theirTaskId(1),
          state: "off",
          pickedUp: { memberName: "Grace", memberTaskState: "archived" },
        },
      ]),
    );
    await expect(sessionStates()).resolves.toEqual(["off"]);
    await expect(
      bed.module
        .get(SessionService)
        .startOf(THEIR_SESSION, bed.module.get(TaskService)),
    ).rejects.toMatchObject({ code: "SESSION.MEMBER_TASK_GONE" });
  });

  it("refuses a new session on a task its member archived with SESSION.MEMBER_TASK_GONE, and keeps no row of it", async () => {
    await archiveTheirs();

    await expect(
      bed.module.get(SessionService).create({
        id: ANOTHER_SESSION,
        taskId: theirTaskId(1),
        prompt: "Read it again",
        model: "opus",
        effort: "high",
        permissionMode: "own",
        fastMode: false,
      }),
    ).rejects.toMatchObject({ code: "SESSION.MEMBER_TASK_GONE" });
    await expect(sessionStates()).resolves.toEqual(["off"]);
  });

  it("refuses to resume a session of a task its member archived with SESSION.MEMBER_TASK_GONE, and leaves it off", async () => {
    await archiveTheirs();

    await expect(
      bed.module.get(SessionService).turn(THEIR_SESSION, "on"),
    ).rejects.toMatchObject({ code: "SESSION.MEMBER_TASK_GONE" });
    await expect(sessionStates()).resolves.toEqual(["off"]);
  });

  it("announces the picked-up task once its member archives it, so the page reads the tasks again", async () => {
    const announced: string[] = [];
    bed.module.get(EventBus).subscribe((event) => {
      if (event instanceof PickedUpTaskChangedEvent) {
        announced.push(event.taskId);
      }
    });

    await pullTheirs(bed, {
      tasks: [
        theirTask(1, {
          archivedAt: new Date().toISOString(),
          updatedAt: LATER,
        }),
      ],
    });

    await vi.waitFor(() => {
      expect(announced).toEqual([theirTaskId(1)]);
    });
  });

  it("counts a task archived long ago, out of the sync window, as archived", async () => {
    await pullTheirs(bed, {
      tasks: [
        theirTask(1, {
          archivedAt: "2026-01-01T09:00:00.000Z",
          updatedAt: LATER,
        }),
      ],
    });

    await vi.waitFor(() =>
      expect(listed()).resolves.toMatchObject([
        { state: "off", pickedUp: { memberTaskState: "archived" } },
      ]),
    );
  });

  it("shows the task gone when its member deletes it, and lets it come back when they restore it", async () => {
    await pullTheirs(bed, {
      tasks: [theirTask(1, { deletedAt: LATER, updatedAt: LATER })],
    });

    await vi.waitFor(() =>
      expect(listed()).resolves.toMatchObject([
        { state: "off", pickedUp: { memberTaskState: "gone" } },
      ]),
    );
    await expect(
      bed.module.get(TaskService).lockOf(theirTaskId(1)),
    ).resolves.toEqual({ kind: "refused", reason: "gone" });

    await pullTheirs(bed, {
      tasks: [theirTask(1, { updatedAt: "2026-11-05T09:00:00.000Z" })],
    });

    await vi.waitFor(() =>
      expect(listed()).resolves.toMatchObject([
        { state: "off", pickedUp: { memberTaskState: "on" } },
      ]),
    );
    await expect(
      bed.module.get(TaskService).lockOf(theirTaskId(1)),
    ).resolves.toMatchObject({ kind: "folder" });
  });

  it("stops the processes of its worktree and asks teardown when its member archives it", async () => {
    scripts.scripts.write(`${worktree}/.verdikt/teardown.sh`, TEARDOWN);
    const shell = await bed.module.get(ProcessService).start({
      owner: { kind: "worktree", id: theirTaskId(1) },
      command: "zsh",
      args: ["-l"],
      cwd: worktree,
    });

    await archiveTheirs();
    const asked = await settledScript(bed.module, {
      taskId: theirTaskId(1),
      script: "teardown",
      statuses: ["waiting"],
    });

    await expect(shell.exited).resolves.toMatchObject({ signal: "SIGTERM" });
    expect(asked.state.question).toMatchObject({ content: TEARDOWN });
    await expect(
      bed.module.get(TaskService).stateOf(theirTaskId(1)),
    ).resolves.toBe("off");
  });

  it("asks no teardown again when its member archives a task I already turned off", async () => {
    await turnTheirTask(bed, { state: "off" });
    const turns: string[] = [];
    bed.events
      .pipe(ofType(TaskStateChangedEvent))
      .subscribe(({ state }) => turns.push(state));

    await archiveTheirs();

    expect(turns).toEqual([]);
  });
});
