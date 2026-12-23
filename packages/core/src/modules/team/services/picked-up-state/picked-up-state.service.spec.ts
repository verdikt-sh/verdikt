import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EventBus, ofType } from "@nestjs/cqrs";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { PickedUpTaskChangedEvent } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task-changed.event";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import { TaskService } from "@repo/core/modules/task/task.service";
import { PickUpMemberTaskCommand } from "@repo/core/modules/team/commands/pick-up-member-task/pick-up-member-task.command";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";
import { PickedUpStateService } from "@repo/core/modules/team/services/picked-up-state/picked-up-state.service";
import {
  type FakeScripts,
  fakeScriptsOf,
  settledScript,
} from "@repo/core/test-utils/script-testing";
import { pickUpATask } from "@repo/core/test-utils/task-creation-testing";
import {
  bootTeam,
  connectTeam,
  listedTasks,
  mirroredTaskIds,
  pullTheirs,
  startTheirSession,
  TEAM_ORG,
  type TeamBed,
  THEIR_SESSION,
  theirTask,
  theirTaskId,
  turnTheirTask,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LATER = "2026-11-04T09:00:00.000Z";
const ANOTHER_SESSION = "0190a3c2-7b1e-7c00-9000-000000000002";
const ARCHIVED_LONG_AGO_MS = 60 * 86_400_000;
const NOT_FOLLOWED = "the state of a picked-up task could not be followed";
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

  function states(): PickedUpStateService {
    return bed.module.get(PickedUpStateService);
  }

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

  it("catches up on its member's archive at the next change of the server's link when it could not follow it", async () => {
    vi.spyOn(
      bed.module.get(TaskService),
      "followMemberTask",
    ).mockRejectedValueOnce(new Error("disk I/O error"));
    await pullTheirs(bed, {
      tasks: [
        theirTask(1, {
          archivedAt: new Date().toISOString(),
          updatedAt: LATER,
        }),
      ],
    });
    await vi.waitFor(() =>
      expect(bed.logger.messages("warn")).toContain(NOT_FOLLOWED),
    );
    await expect(listed()).resolves.toMatchObject([
      { state: "on", pickedUp: { memberTaskState: "on" } },
    ]);

    bed.events.publish(new ServerStateChangedEvent(TEAM_ORG, true));

    await vi.waitFor(() =>
      expect(listed()).resolves.toMatchObject([
        { state: "off", pickedUp: { memberTaskState: "archived" } },
      ]),
    );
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
    const now = bed.clock.now().getTime();
    await pullTheirs(bed, {
      tasks: [
        theirTask(1, {
          archivedAt: new Date(now - ARCHIVED_LONG_AGO_MS).toISOString(),
          updatedAt: LATER,
        }),
      ],
    });
    await expect(mirroredTaskIds(bed.module)).resolves.toEqual([]);

    await states().follow(null);

    await expect(listed()).resolves.toMatchObject([
      { state: "off", pickedUp: { memberTaskState: "archived" } },
    ]);
  });

  it("leaves a mirrored task as it is while its member's name is not known, then follows it", async () => {
    const names = vi
      .spyOn(bed.module.get(ServerService), "memberNames")
      .mockResolvedValue(new Map());
    await pullTheirs(bed, {
      tasks: [theirTask(1, { state: "off", updatedAt: LATER })],
    });
    await states().follow(null);

    await expect(listed()).resolves.toMatchObject([
      { state: "on", pickedUp: { memberTaskState: "on" } },
    ]);
    expect(bed.logger.messages("warn")).not.toContain(NOT_FOLLOWED);

    names.mockRestore();
    await states().follow(null);

    await expect(listed()).resolves.toMatchObject([
      { state: "on", pickedUp: { memberTaskState: "off" } },
    ]);
  });

  it("leaves a task picked up in another organisation as it is, since the board shown does not hold it", async () => {
    const [repo] = await bed.module.get(RepoService).known();
    await pickUpATask(bed, {
      taskId: theirTaskId(2),
      repoId: repo?.id ?? "",
    });

    await states().follow(null);
    await states().follow([theirTaskId(2)]);

    const tasks = await listedTasks(bed);
    expect(tasks.find(({ id }) => id === theirTaskId(2))).toMatchObject({
      state: "on",
      pickedUp: { memberTaskState: "on" },
    });
  });

  it("reads only the picked-up tasks a change of the board touches", async () => {
    await states().follow(null);
    const read = vi.spyOn(bed.module.get(BoardService), "task");

    await states().follow([theirTaskId(2)]);
    expect(read).not.toHaveBeenCalled();

    await states().follow([theirTaskId(1), theirTaskId(2)]);
    expect(read.mock.calls).toEqual([[theirTaskId(1)]]);
  });

  it("follows nothing, and finds nothing wrong, when a server's link is lost or no organisation is shown", async () => {
    await states().follow(null);
    const read = vi.spyOn(bed.module.get(TaskService), "pickedUp");

    states().handle(new ServerStateChangedEvent(TEAM_ORG, false));
    await states().follow([]);
    expect(read).toHaveBeenCalledTimes(1);

    await bed.server.disconnect(TEAM_ORG);
    const warned = bed.logger.messages("warn").length;
    await states().follow(null);

    expect(bed.logger.messages("warn")).toHaveLength(warned);
    await expect(listed()).resolves.toMatchObject([
      { state: "on", pickedUp: { memberTaskState: "on" } },
    ]);
  });

  it("keeps the tasks as they are and warns when they cannot be read, then follows them the next time", async () => {
    await pullTheirs(bed, { tasks: [theirTask(1)] });
    await states().follow(null);
    const warned = bed.logger.messages("warn").length;
    vi.spyOn(bed.module.get(TaskService), "pickedUp").mockRejectedValueOnce(
      new Error("disk I/O error"),
    );

    await expect(states().follow(null)).resolves.toBeUndefined();

    expect(bed.logger.messages("warn")).toHaveLength(warned + 1);
    await expect(listed()).resolves.toMatchObject([{ state: "on" }]);
    await archiveTheirs();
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
