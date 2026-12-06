import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ofType } from "@nestjs/cqrs";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import type { ScriptName } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import { TaskService } from "@repo/core/modules/task/task.service";
import { PickUpMemberTaskCommand } from "@repo/core/modules/team/commands/pick-up-member-task/pick-up-member-task.command";
import { PutDownMemberTaskCommand } from "@repo/core/modules/team/commands/put-down-member-task/put-down-member-task.command";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  type FakeScripts,
  fakeScriptsOf,
  settledScript,
} from "@repo/core/test-utils/script-testing";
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
  turnTheirTask,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TEARDOWN = "#!/bin/sh\ndocker compose down\n";

describe("PutDownMemberTaskCommand", () => {
  let directory: string;
  let bed: TeamBed;
  let scripts: FakeScripts;
  let worktree: string;

  beforeEach(async () => {
    directory = await realpath(
      await mkdtemp(join(tmpdir(), "verdikt-put-down-")),
    );
    bed = await bootTeam({ directory, imports: [CoreScriptModule] });
    scripts = fakeScriptsOf(bed.module);
    await connectTeam(bed);
    const repo = await bed.addRepo({ root: "/code/platform" });
    await pullTheirs(bed, { tasks: [theirTask(1), theirTask(2)] });
    const picked = await bed.commands.execute(
      new PickUpMemberTaskCommand({ taskId: theirTaskId(1), repoId: repo.id }),
    );
    worktree = picked.worktree.path ?? "";
    await settled("launch", ["absent"]);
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

  function turnsOf(): TaskStateChangedEvent["state"][] {
    const turns: TaskStateChangedEvent["state"][] = [];
    bed.events
      .pipe(ofType(TaskStateChangedEvent))
      .subscribe(({ state }) => turns.push(state));
    return turns;
  }

  it("turns the task off, stops the processes of its worktree and asks teardown", async () => {
    scripts.scripts.write(`${worktree}/.verdikt/teardown.sh`, TEARDOWN);
    const shell = await bed.module.get(ProcessService).start({
      owner: { kind: "worktree", id: theirTaskId(1) },
      command: "zsh",
      args: ["-l"],
      cwd: worktree,
    });
    const turns = turnsOf();

    await putDown();
    const asked = await settled("teardown", ["waiting"]);

    expect(turns).toEqual(["off"]);
    await expect(shell.exited).resolves.toMatchObject({ signal: "SIGTERM" });
    expect(asked.state.question).toMatchObject({ content: TEARDOWN });
    await expect(
      bed.module.get(TaskService).stateOf(theirTaskId(1)),
    ).resolves.toBe("off");
  });

  it("asks no teardown again when the task was already off", async () => {
    await turnTheirTask(bed, { state: "off" });
    const turns = turnsOf();

    await putDown();

    expect(turns).toEqual([]);
  });

  it("stays put down and off, with off as its last turn, when it is turned on at the same time", async () => {
    await turnTheirTask(bed, { state: "off" });
    const turns = turnsOf();

    await Promise.all([turnTheirTask(bed, { state: "on" }), putDown()]);

    await expect(bed.module.get(TaskService).pickedUp()).resolves.toEqual([]);
    await expect(
      bed.module.get(TaskService).stateOf(theirTaskId(1)),
    ).resolves.toBe("off");
    expect(turns.at(-1)).toBe("off");
  });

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

  it("refuses with SESSION.TASK_PUT_DOWN to resume or start a session of a task I put down, and leaves it off", async () => {
    const sessions = bed.module.get(SessionService);
    await putDown();

    await expect(sessions.turn(THEIR_SESSION, "on")).rejects.toMatchObject({
      code: "SESSION.TASK_PUT_DOWN",
    });
    await expect(
      sessions.startOf(THEIR_SESSION, bed.module.get(TaskService)),
    ).rejects.toMatchObject({ code: "SESSION.TASK_PUT_DOWN" });
    const turned = await sessions.forTasks([theirTaskId(1)]);
    expect(turned.get(theirTaskId(1))).toMatchObject([{ state: "off" }]);
  });

  it("turns off the sessions of a task I put down when it is turned off, without making it one of my own tasks", async () => {
    await putDown();

    await expect(
      bed.module.get(TaskService).turnOff(theirTaskId(1)),
    ).resolves.toBe(false);

    await expect(listedTaskIds(bed)).resolves.toEqual([]);
  });
});
