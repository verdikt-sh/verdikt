import { ofType } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  PICKED_UP_TASK_REPOSITORY,
  type PickedUpTaskRepositoryPort,
} from "@repo/core/modules/task/database/picked-up-task/picked-up-task.repository.port";
import { PickedUpTaskChangedEvent } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task-changed.event";
import { TaskRelaunchAskedEvent } from "@repo/core/modules/task/domain/task/task-relaunch-asked.event";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import type { PickUpInput } from "@repo/core/modules/task/services/task-pick-up/task-pick-up.types";
import type { TaskResponseDto } from "@repo/core/modules/task/task.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootTaskCreation,
  createTaskInRepo,
  fakeLockedCopiesDiskOf,
  pickUpATask,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const THEIRS = "0190a3c2-7b1e-7c00-8000-000000000001";
const ELSEWHERE = "0190a3c2-7b1e-7c00-8000-000000000002";
const UNKNOWN = "0190a3c2-7b1e-7c00-8000-0000000000ff";
const ROOT = "/code/platform";
const COPIES_WAIT_MS = 10_000;
const PERSONAL = { orgId: "local", owner: "me" };

describe("TaskPickUpService", () => {
  let bed: TaskCreationBed;
  let tasks: TaskService;
  let repoId: string;

  beforeEach(async () => {
    bed = await bootTaskCreation();
    tasks = bed.module.get(TaskService);
    ({ id: repoId } = await bed.addRepo({ root: ROOT }));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  function pickedUp(taskId = THEIRS): Promise<TaskResponseDto> {
    return pickUpATask(bed, { taskId, repoId });
  }

  function pickedUpInto(into: string): Promise<TaskResponseDto> {
    return tasks.pickUp({ ...theirs(), repoId: into });
  }

  function theirs(): PickUpInput {
    return {
      taskId: THEIRS,
      repoId,
      orgId: "org-1",
      memberId: "member-grace",
      memberName: "Grace",
      title: "Their task",
      taskFolder: "ship-the-sync",
      memberTaskState: "on",
      lockedCopies: () => Promise.resolve(null),
    };
  }

  async function listed(taskId = THEIRS): Promise<TaskResponseDto | undefined> {
    const { tasks: all } = await bed.queries.execute(new ListTasksQuery());
    return all.find(({ id }) => id === taskId);
  }

  function announced(): object[] {
    const seen: object[] = [];
    bed.events
      .pipe(
        ofType(
          TaskStateChangedEvent,
          TaskRelaunchAskedEvent,
          PickedUpTaskChangedEvent,
        ),
      )
      .subscribe((event) => seen.push(event));
    return seen;
  }

  function turnedOff() {
    return vi.spyOn(bed.module.get(SessionService), "turnOffAll");
  }

  describe("picking up", () => {
    it("picks nothing up when the task cannot be kept, and picks it up when asked again", async () => {
      const rows = bed.module.get<symbol, PickedUpTaskRepositoryPort>(
        PICKED_UP_TASK_REPOSITORY,
      );
      vi.spyOn(rows, "save").mockRejectedValueOnce(new Error("disk full"));

      await expect(pickedUp()).rejects.toThrow("disk full");

      await expect(tasks.isPickedUp(THEIRS)).resolves.toBe(false);
      expect(bed.git.worktreesOf(ROOT)).toEqual([]);
      await expect(pickedUp()).resolves.toMatchObject({
        worktree: { status: "ready" },
      });
    });

    it("keeps the task on, with the reason, when its worktree cannot be made", async () => {
      bed.git.removeRepository(ROOT);

      await pickedUp();

      await expect(listed()).resolves.toMatchObject({
        state: "on",
        worktree: { status: "failed", failure: "repo-missing" },
      });
    });

    it("refuses the id of a task of mine, and keeps that task mine", async () => {
      await createTaskInRepo(bed, {
        taskId: THEIRS,
        root: "/code/mine",
        originUrl: "git@github.com:northwind/mine.git",
      });

      await expect(pickedUp()).rejects.toBeInstanceOf(ArgumentInvalidException);

      await expect(tasks.isPickedUp(THEIRS)).resolves.toBe(false);
      await expect(listed()).resolves.toMatchObject({ pickedUp: null });
    });

    it("gives back the worktree a task left with its organisation, never a second one", async () => {
      const first = await pickedUpInto(repoId);
      await tasks.leaveOrganisation("org-1", PERSONAL);
      const seen = announced();

      const again = await pickedUpInto(repoId);

      expect(again).toMatchObject({
        state: "on",
        branch: first.branch,
        worktree: first.worktree,
      });
      await expect(listed()).resolves.toMatchObject({
        branch: first.branch,
        worktree: first.worktree,
      });
      expect(bed.git.worktreesOf(ROOT)).toHaveLength(1);
      expect(seen).toEqual([new TaskStateChangedEvent(THEIRS, "on")]);
    });

    it("stays in the repository of the worktree it left, whatever repository is picked", async () => {
      await pickedUpInto(repoId);
      await tasks.leaveOrganisation("org-1", PERSONAL);
      const other = await bed.addRepo({ root: "/code/other" });

      await pickedUpInto(other.id);

      await expect(listed()).resolves.toMatchObject({ repoName: "platform" });
      expect(bed.git.worktreesOf("/code/other")).toEqual([]);
    });

    it("knows the worktree it made, not the one that failed before I left the organisation", async () => {
      vi.spyOn(bed.git, "addWorktree").mockResolvedValueOnce("timed-out");
      await pickedUp();
      await tasks.leaveOrganisation("org-1", PERSONAL);
      const other = await bed.addRepo({ root: "/code/other" });

      const again = await pickUpATask(bed, {
        taskId: THEIRS,
        repoId: other.id,
      });

      const [made] = bed.git.worktreesOf("/code/other");
      expect(again.worktree).toMatchObject({
        status: "ready",
        path: made?.path,
      });
      await expect(listed()).resolves.toMatchObject({
        branch: made?.branch,
        worktree: { status: "ready", path: made?.path },
      });
      await expect(
        bed.module.get(WorktreeService).placeOf(THEIRS),
      ).resolves.toEqual({ path: made?.path, repoId: other.id });
    });

    it("shows the worktree it made ready, though an earlier one could not be written down", async () => {
      vi.spyOn(bed.worktreeRows, "save").mockRejectedValueOnce(
        new Error("disk full"),
      );
      await pickedUp();
      await expect(listed()).resolves.toMatchObject({
        worktree: { status: "failed", failure: "unknown" },
      });
      await tasks.leaveOrganisation("org-1", PERSONAL);

      await pickedUp();

      await expect(listed()).resolves.toMatchObject({
        worktree: { status: "ready" },
      });
    });

    it("makes one worktree when it is asked twice at once, and refuses the second", async () => {
      const [first, second] = await Promise.allSettled([
        pickedUp(),
        pickedUp(),
      ]);

      expect(first).toMatchObject({
        status: "fulfilled",
        value: { worktree: { status: "ready" } },
      });
      expect(second).toMatchObject({
        status: "rejected",
        reason: expect.any(ArgumentInvalidException),
      });
      expect(bed.git.worktreesOf(ROOT)).toHaveLength(1);
    });
  });

  describe("following the member task", () => {
    it("takes the title its member gives, and none for a task I did not pick up", async () => {
      await pickedUp();

      await tasks.retitlePickedUp(THEIRS, "Their new title");
      await tasks.retitlePickedUp(UNKNOWN, "Their new title");

      await expect(listed()).resolves.toMatchObject({
        title: "Their new title",
      });
      await expect(tasks.isPickedUp(UNKNOWN)).resolves.toBe(false);
    });

    it("moves to the task folder of its member once, its sessions off and the copies it left removed", async () => {
      const { worktree } = await pickedUp();
      const removed = vi.spyOn(fakeLockedCopiesDiskOf(bed.module), "remove");
      const off = turnedOff();

      await tasks.followPickedUpFolder(THEIRS, "ship-the-sync");
      await tasks.followPickedUpFolder(THEIRS, "ship-the-sync");
      await tasks.followPickedUpFolder(UNKNOWN, "ship-the-sync");

      expect(off.mock.calls).toEqual([[THEIRS]]);
      expect(removed.mock.calls).toEqual([
        [{ worktreePath: worktree.path, folder: "their-task" }],
      ]);
      await expect(tasks.pickedUp()).resolves.toMatchObject([
        { taskId: THEIRS, taskFolder: "ship-the-sync" },
      ]);
      await expect(tasks.lockOf(THEIRS)).resolves.toEqual({
        kind: "folder",
        folder: `${String(worktree.path)}/.verdikt/tasks/ship-the-sync`,
      });
    });

    it.each(["archived", "gone"] as const)(
      "turns off with its sessions and refuses to start one once %s, announced once",
      async (state) => {
        await pickedUp();
        const off = turnedOff();
        const seen = announced();

        await tasks.followMemberTask(THEIRS, state);
        await tasks.followMemberTask(THEIRS, state);
        await tasks.followMemberTask(UNKNOWN, state);

        expect(off.mock.calls).toEqual([[THEIRS]]);
        expect(seen).toEqual([
          new TaskStateChangedEvent(THEIRS, "off"),
          new PickedUpTaskChangedEvent(THEIRS),
        ]);
        await expect(tasks.lockOf(THEIRS)).resolves.toEqual({
          kind: "refused",
          reason: state,
        });
      },
    );

    it("announces no turn when its member task only turns off, or ends once mine is off", async () => {
      await pickedUp();
      const off = turnedOff();
      const seen = announced();

      await tasks.followMemberTask(THEIRS, "off");
      expect(off).not.toHaveBeenCalled();
      await tasks.turnOff(THEIRS);
      await tasks.followMemberTask(THEIRS, "gone");

      expect(seen).toEqual([
        new PickedUpTaskChangedEvent(THEIRS),
        new TaskStateChangedEvent(THEIRS, "off"),
        new PickedUpTaskChangedEvent(THEIRS),
      ]);
    });

    it("turns no session off again when the member task ends once I put it down, and stays refused as put down", async () => {
      await pickedUp();
      await tasks.putDown(THEIRS);
      const off = turnedOff();

      await tasks.followMemberTask(THEIRS, "archived");

      expect(off).not.toHaveBeenCalled();
      await expect(tasks.lockOf(THEIRS)).resolves.toEqual({
        kind: "refused",
        reason: "put-down",
      });
    });
  });

  function rowsOf(): PickedUpTaskRepositoryPort {
    return bed.module.get<symbol, PickedUpTaskRepositoryPort>(
      PICKED_UP_TASK_REPOSITORY,
    );
  }

  describe("ending while a session of it is created", () => {
    const LATE = "0193f5a0-7c1e-7a00-8000-0000000000c3";

    function createLate(): Promise<unknown> {
      return bed.module.get(SessionService).create({
        id: LATE,
        taskId: THEIRS,
        prompt: "Read their plan",
        model: "opus",
        effort: "high",
        permissionMode: "own",
        fastMode: false,
      });
    }

    async function lateSession(): Promise<unknown> {
      const sessions = await bed.module.get(SessionService).forTasks([THEIRS]);
      return sessions.get(THEIRS)?.find(({ id }) => id === LATE) ?? null;
    }

    it.each([
      {
        way: "I put it down",
        end: () => tasks.putDown(THEIRS),
        code: "SESSION.TASK_PUT_DOWN",
      },
      {
        way: "its member archived it",
        end: () => tasks.followMemberTask(THEIRS, "archived"),
        code: "SESSION.MEMBER_TASK_GONE",
      },
    ])(
      "refuses the session once its sessions are off, before $way is kept",
      async ({ end, code }) => {
        await pickedUp();
        const rows = rowsOf();
        const save = rows.save.bind(rows);
        const created: Promise<unknown>[] = [];
        vi.spyOn(rows, "save").mockImplementationOnce(async (task) => {
          created.push(createLate());
          await Promise.allSettled(created);
          await save(task);
        });

        await end();

        await expect(created[0]).rejects.toMatchObject({ code });
        await expect(lateSession()).resolves.toBeNull();
      },
    );

    it("refuses the session once its sessions are off, before the leave of its organisation forgets it", async () => {
      await pickedUp();
      const rows = rowsOf();
      const forget = rows.delete.bind(rows);
      const created: Promise<unknown>[] = [];
      vi.spyOn(rows, "delete").mockImplementationOnce(async (task) => {
        created.push(createLate());
        await Promise.allSettled(created);
        return forget(task);
      });

      await tasks.leaveOrganisation("org-1", PERSONAL);

      await expect(created[0]).rejects.toMatchObject({
        code: "SESSION.MEMBER_TASK_GONE",
      });
      await expect(lateSession()).resolves.toBeNull();
    });

    it("refuses the session of a task forgotten with its organisation, until it is picked up again", async () => {
      await pickedUp();
      await tasks.leaveOrganisation("org-1", PERSONAL);

      await expect(createLate()).rejects.toMatchObject({
        code: "SESSION.MEMBER_TASK_GONE",
      });

      await pickedUp();
      await expect(createLate()).resolves.toMatchObject({ id: LATE });
    });

    it("gives its sessions back when its sessions could not be turned off", async () => {
      await pickedUp();
      turnedOff().mockRejectedValueOnce(new Error("disk I/O error"));

      await expect(tasks.putDown(THEIRS)).rejects.toThrow("disk I/O error");

      await expect(createLate()).resolves.toMatchObject({ id: LATE });
    });
  });

  describe("turning", () => {
    it("asks a relaunch when turned on while on, and none once put down or ended", async () => {
      await pickedUp();
      const seen = announced();

      await expect(tasks.turnOn(THEIRS)).resolves.toBe(false);
      expect(seen).toEqual([new TaskRelaunchAskedEvent(THEIRS)]);
      await tasks.followMemberTask(THEIRS, "gone");
      await tasks.putDown(THEIRS);
      seen.length = 0;

      await expect(tasks.turnOn(THEIRS)).resolves.toBe(false);
      expect(seen).toEqual([]);
    });
  });

  describe("leaving an organisation", () => {
    it("waits for the copies of a task picked up again no longer than their bound", async () => {
      await pickedUp();
      await tasks.putDown(THEIRS);
      const asked = Promise.withResolvers<undefined>();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const again = tasks.pickUp({
          ...theirs(),
          lockedCopies: () => {
            asked.resolve(undefined);
            return new Promise<never>(() => undefined);
          },
        });
        await asked.promise;
        const left = tasks.leaveOrganisation("org-1", PERSONAL);

        await vi.advanceTimersByTimeAsync(COPIES_WAIT_MS);

        await expect(again).resolves.toMatchObject({ state: "on" });
        await left;
        await expect(tasks.isPickedUp(THEIRS)).resolves.toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it("turns off and forgets the tasks picked up in it alone, and gives my tasks of it back to Personal", async () => {
      await pickedUp();
      await tasks.pickUp({
        taskId: ELSEWHERE,
        repoId,
        orgId: "org-2",
        memberId: "member-ada",
        memberName: "Ada",
        title: "Another task",
        taskFolder: null,
        memberTaskState: "on",
        lockedCopies: () => Promise.resolve(null),
      });
      const off = turnedOff();
      const seen = announced();

      await tasks.leaveOrganisation("org-1", PERSONAL);

      expect(off.mock.calls).toEqual([[THEIRS]]);
      expect(seen).toEqual([
        new TaskStateChangedEvent(THEIRS, "off"),
        new PickedUpTaskChangedEvent(THEIRS),
      ]);
      await expect(tasks.pickedUp()).resolves.toMatchObject([
        { taskId: ELSEWHERE },
      ]);
    });

    it("announces no turn off for a picked-up task that was off already", async () => {
      await pickedUp();
      await tasks.turnOff(THEIRS);
      const seen = announced();

      await tasks.leaveOrganisation("org-1", PERSONAL);

      expect(seen).toEqual([new PickedUpTaskChangedEvent(THEIRS)]);
    });
  });
});
