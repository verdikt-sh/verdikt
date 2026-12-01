import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { SessionTurnedOnEvent } from "@repo/core/modules/session/domain/session/session-turned-on.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { PickUpMemberTaskCommand } from "@repo/core/modules/team/commands/pick-up-member-task/pick-up-member-task.command";
import { PutDownMemberTaskCommand } from "@repo/core/modules/team/commands/put-down-member-task/put-down-member-task.command";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootTeam,
  connectTeam,
  listedTaskIds,
  pullTheirs,
  startTheirSession,
  type TeamBed,
  THEIR_SESSION,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("PutDownMemberTaskCommand", () => {
  let directory: string;
  let bed: TeamBed;

  beforeEach(async () => {
    directory = await realpath(
      await mkdtemp(join(tmpdir(), "verdikt-put-down-")),
    );
    bed = await bootTeam({ directory });
    await connectTeam(bed);
    const repo = await bed.addRepo({ root: "/code/platform" });
    await pullTheirs(bed, { tasks: [theirTask(1), theirTask(2)] });
    await bed.commands.execute(
      new PickUpMemberTaskCommand({ taskId: theirTaskId(1), repoId: repo.id }),
    );
    await startTheirSession(bed);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  function putDown(taskId = theirTaskId(1)): Promise<void> {
    return bed.commands.execute(new PutDownMemberTaskCommand({ taskId }));
  }

  it("takes the task out of my tasks and turns its sessions off, keeping its worktree and sessions", async () => {
    await expect(listedTaskIds(bed)).resolves.toEqual([theirTaskId(1)]);

    await putDown();

    await expect(listedTaskIds(bed)).resolves.toEqual([]);
    const sessions = await bed.module
      .get(SessionService)
      .forTasks([theirTaskId(1)]);
    expect(sessions.get(theirTaskId(1))).toMatchObject([
      { id: THEIR_SESSION, state: "off" },
    ]);
    await expect(
      bed.module.get(WorktreeService).placeOf(theirTaskId(1)),
    ).resolves.not.toBeNull();
    await expect(bed.module.get(TaskService).pickedUp()).resolves.toEqual([]);
    await expect(
      bed.module.get(TaskService).isPickedUp(theirTaskId(1)),
    ).resolves.toBe(true);
  });

  it("refuses with TEAM.NOT_PICKED_UP a task I did not pick up, or already put down", async () => {
    await expect(putDown(theirTaskId(2))).rejects.toMatchObject({
      code: "TEAM.NOT_PICKED_UP",
    });

    await putDown();

    await expect(putDown()).rejects.toMatchObject({
      code: "TEAM.NOT_PICKED_UP",
    });
  });

  it("keeps the task in my tasks, and lets me put it down again, when its sessions cannot be turned off", async () => {
    vi.spyOn(
      bed.module.get(SessionService),
      "turnOffAll",
    ).mockRejectedValueOnce(new Error("the session is stuck"));

    await expect(putDown()).rejects.toThrow(/stuck/u);

    await expect(listedTaskIds(bed)).resolves.toEqual([theirTaskId(1)]);
    await putDown();
    await expect(listedTaskIds(bed)).resolves.toEqual([]);
  });

  it("refuses with SESSION.TASK_PUT_DOWN to start a session of a task I put down, and turns it off again if it turns on", async () => {
    const sessions = bed.module.get(SessionService);
    await putDown();

    await sessions.turn(THEIR_SESSION, "on");
    bed.events.publish(new SessionTurnedOnEvent(theirTaskId(1)));

    await vi.waitFor(async () => {
      const turned = await sessions.forTasks([theirTaskId(1)]);
      expect(turned.get(theirTaskId(1))).toMatchObject([{ state: "off" }]);
    });
    await sessions.turn(THEIR_SESSION, "on");
    await expect(
      sessions.startOf(THEIR_SESSION, bed.module.get(TaskService)),
    ).rejects.toMatchObject({ code: "SESSION.TASK_PUT_DOWN" });
  });

  it("turns off the sessions of a task I put down when it is turned off, without making it one of my own tasks", async () => {
    await putDown();

    await expect(
      bed.module.get(TaskService).turnOff(theirTaskId(1)),
    ).resolves.toBe(false);

    await expect(listedTaskIds(bed)).resolves.toEqual([]);
  });
});
