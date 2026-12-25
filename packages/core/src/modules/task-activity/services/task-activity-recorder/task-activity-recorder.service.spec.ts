import type { EventBus } from "@nestjs/cqrs";
import type { ClockService } from "@repo/core/modules/clock/clock.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { SessionService } from "@repo/core/modules/session/session.service";
import type { TaskActivityRepositoryPort } from "@repo/core/modules/task-activity/database/task-activity/task-activity.repository.port";
import { TaskActivityDomainService } from "@repo/core/modules/task-activity/domain/services/task-activity/task-activity.domain-service";
import { TaskActivityChangedEvent } from "@repo/core/modules/task-activity/domain/task-activity/task-activity-changed.event";
import { TaskActivitySavedEvent } from "@repo/core/modules/task-activity/domain/task-activity/task-activity-saved.event";
import { TaskActivityAggregate } from "@repo/core/modules/task-activity/domain/task-activity/task-activity.aggregate";
import type { TaskActivity } from "@repo/core/modules/task-activity/domain/task-activity/task-activity.types";
import { TaskActivityOwnerService } from "@repo/core/modules/task-activity/services/task-activity-owner/task-activity-owner.service";
import type { TaskActivityReadService } from "@repo/core/modules/task-activity/services/task-activity-read/task-activity-read.service";
import {
  ACTIVITY_THROTTLE_MS,
  TaskActivityRecorderService,
} from "@repo/core/modules/task-activity/services/task-activity-recorder/task-activity-recorder.service";
import type {
  TaskService,
  TaskSummary,
} from "@repo/core/modules/task/task.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const ORG_ID = "0193f5a0-7c1e-7a00-8000-000000000001";
const SESSION_ID = "0190a3c2-7b1e-7c00-8000-0000000000c1";
const PERSONAL_ID = "0193f5a0-7c1e-7a00-8000-000000000009";

const SHARING = {
  orgId: ORG_ID,
  owner: "0190a3c2-7b1e-7c00-8000-0000000000e1",
  visibility: "organization",
};

const IDLE: TaskActivity = {
  flow: null,
  sessions: 1,
  working: 0,
  needsInput: 0,
  failed: 0,
  unread: 0,
};

interface SessionStatusChanges {
  changes: { sessionId: string }[];
}

interface Saved {
  orgId: string;
  shared: TaskActivity;
  deleted: boolean;
}

function copyOf(activity: TaskActivityAggregate): TaskActivityAggregate {
  return new TaskActivityAggregate({
    id: activity.id,
    props: {
      orgId: activity.orgId,
      owner: activity.owner,
      visibility: activity.visibility,
      shared: activity.shared,
      deletedAt: activity.deletedAt,
    },
    createdAt: activity.createdAt,
    updatedAt: activity.updatedAt,
  });
}

interface Recording {
  recorder: TaskActivityRecorderService;
  reads: () => number;
  saves: Saved[];
  published: unknown[];
  show: (activity: TaskActivity) => void;
  storeReads: () => number;
  slowNextRead: (until: Promise<void>) => void;
  deleteTask: () => void;
  failNextSummaries: () => void;
  changeSessionTwice: () => void;
  slowNextSave: (until: Promise<void>) => void;
  leave: () => Promise<void>;
  storedOrgId: () => string | null;
}

function recording(followed: readonly string[] = []): Recording {
  let live = IDLE;
  let reads = 0;
  let slow: Promise<void> | null = null;
  let storeReads = 0;
  const stored = new Map<string, TaskActivityAggregate>();
  let deleted = false;
  let orgId = ORG_ID;
  let slowSave: Promise<void> | null = null;
  const saves: Saved[] = [];
  const published: unknown[] = [];
  let summariesFail = false;
  let booting = true;
  const statuses = Promise.withResolvers<SessionStatusChanges>();
  const sessions = {
    forTasks: (taskIds: readonly string[]) =>
      Promise.resolve(
        new Map(
          booting
            ? taskIds.map((id) => [id, [{ id: `session of ${id}` }]])
            : [[TASK_ID, [{ id: SESSION_ID }]]],
        ),
      ),
    watchStatuses: async function* () {
      yield await statuses.promise;
      yield await statuses.promise;
      await new Promise(() => undefined);
    },
  };
  const tasks: Pick<TaskService, "sharingOf" | "sharings" | "summaries"> = {
    sharingOf: () => Promise.resolve(deleted ? null : { ...SHARING, orgId }),
    sharings: () =>
      Promise.resolve(
        new Map(
          deleted ? [] : followed.map((id) => [id, { ...SHARING, orgId }]),
        ),
      ),
    summaries: () => {
      const fails = summariesFail;
      summariesFail = false;
      return fails
        ? Promise.reject(new Error("database is locked"))
        : Promise.resolve(
            followed.map((taskId) => ({ taskId }) as TaskSummary),
          );
    },
  };
  const reader: Pick<TaskActivityReadService, "liveOf"> = {
    liveOf: async (taskIds) => {
      reads += 1;
      const seen = live;
      const until = slow;
      slow = null;
      if (until !== null) {
        await until;
      }
      return new Map(taskIds.map((id) => [id, seen]));
    },
  };
  const store: TaskActivityRepositoryPort = {
    findAll: () => {
      storeReads += 1;
      return Promise.resolve([...stored.values()].map(copyOf));
    },
    getById: (id) => {
      storeReads += 1;
      const found = stored.get(id) ?? null;
      return Promise.resolve(found === null ? null : copyOf(found));
    },
    save: async (written) => {
      const until = slowSave;
      slowSave = null;
      if (until !== null) {
        await until;
      }
      for (const activity of written instanceof TaskActivityAggregate
        ? [written]
        : written) {
        saves.push({
          orgId: activity.orgId,
          shared: activity.shared,
          deleted: activity.deletedAt !== null,
        });
        stored.set(activity.id, copyOf(activity));
      }
    },
    delete: ({ id }) => Promise.resolve(stored.delete(id)),
    forgetOrganisation: (left) => {
      for (const [id, activity] of stored) {
        if (activity.orgId === left) {
          stored.delete(id);
        }
      }
      return Promise.resolve();
    },
    forgetTasks: () => Promise.resolve(),
  };
  const clock: Pick<ClockService, "now"> = {
    now: () => new Date("2026-12-18T09:00:00.000Z"),
  };
  const events: Pick<EventBus, "publish"> = {
    publish: (event: unknown) => {
      published.push(event);
    },
  };
  const owners = new TaskActivityOwnerService(store);
  const recorder = new TaskActivityRecorderService(
    tasks as TaskService,
    sessions as unknown as SessionService,
    reader as TaskActivityReadService,
    store,
    new TaskActivityDomainService(),
    clock as ClockService,
    events as EventBus,
    owners,
    new LoggingService(new FakeLoggerAdapter()),
  );
  return {
    recorder,
    reads: () => reads,
    storeReads: () => storeReads,
    saves,
    published,
    show: (activity) => {
      live = activity;
    },
    slowNextRead: (until) => {
      slow = until;
    },
    failNextSummaries: () => {
      booting = false;
      summariesFail = true;
    },
    changeSessionTwice: () => {
      statuses.resolve({ changes: [{ sessionId: SESSION_ID }] });
    },
    deleteTask: () => {
      deleted = true;
    },
    slowNextSave: (until) => {
      slowSave = until;
    },
    leave: () => {
      orgId = PERSONAL_ID;
      return owners.leaveOrganisation(ORG_ID);
    },
    storedOrgId: () => stored.get(TASK_ID)?.orgId ?? null,
  };
}

describe("TaskActivityRecorderService", () => {
  let bed: Recording;

  beforeEach(() => {
    vi.useFakeTimers();
    bed = recording();
  });

  afterEach(() => {
    bed.recorder.beforeApplicationShutdown();
    vi.useRealTimers();
  });

  it("records a task at once, and once more after the throttle when it changed meanwhile", async () => {
    bed.recorder.schedule(TASK_ID);
    bed.recorder.schedule(TASK_ID);
    bed.recorder.schedule(TASK_ID);
    await vi.advanceTimersByTimeAsync(0);

    expect(bed.reads()).toBe(1);

    await vi.advanceTimersByTimeAsync(ACTIVITY_THROTTLE_MS);

    expect(bed.reads()).toBe(2);

    await vi.advanceTimersByTimeAsync(ACTIVITY_THROTTLE_MS);

    expect(bed.reads()).toBe(2);
  });

  it("saves and announces the shared activity only when it changed", async () => {
    bed.recorder.schedule(TASK_ID);
    await vi.advanceTimersByTimeAsync(ACTIVITY_THROTTLE_MS);

    expect(bed.saves).toHaveLength(1);
    expect(bed.published).toEqual([
      new TaskActivitySavedEvent(TASK_ID, ORG_ID),
      new TaskActivityChangedEvent(TASK_ID),
    ]);

    bed.recorder.schedule(TASK_ID);
    await vi.advanceTimersByTimeAsync(ACTIVITY_THROTTLE_MS);

    expect(bed.saves).toHaveLength(1);
    expect(bed.published).toHaveLength(2);
  });

  it("removes the activity of a deleted task, and announces it to its organisation", async () => {
    bed.recorder.schedule(TASK_ID);
    await vi.advanceTimersByTimeAsync(ACTIVITY_THROTTLE_MS);
    const announced = bed.published.length;

    bed.deleteTask();
    bed.recorder.schedule(TASK_ID);
    await vi.advanceTimersByTimeAsync(0);

    expect(bed.published.slice(announced)).toEqual([
      new TaskActivitySavedEvent(TASK_ID, ORG_ID),
    ]);
    expect(bed.saves.map(({ deleted }) => deleted)).toEqual([false, true]);
  });

  it("records a task's activity one at a time, the last change last", async () => {
    const read = Promise.withResolvers<void>();
    bed.slowNextRead(read.promise);
    bed.recorder.schedule(TASK_ID);
    await vi.advanceTimersByTimeAsync(0);
    bed.show({ ...IDLE, working: 1 });
    bed.recorder.schedule(TASK_ID);
    await vi.advanceTimersByTimeAsync(ACTIVITY_THROTTLE_MS);

    expect(bed.reads()).toBe(1);

    read.resolve();
    await vi.advanceTimersByTimeAsync(0);

    expect(bed.saves.map(({ shared }) => shared.working)).toEqual([0, 1]);
  });

  it("records a task under Personal when its organisation is left while its sessions are read", async () => {
    const read = Promise.withResolvers<void>();
    bed.slowNextRead(read.promise);
    bed.recorder.schedule(TASK_ID);
    await vi.advanceTimersByTimeAsync(0);

    await bed.leave();
    read.resolve();
    await vi.advanceTimersByTimeAsync(0);

    expect(bed.saves.map(({ orgId }) => orgId)).toEqual([PERSONAL_ID]);
  });

  it("forgets an activity that was being saved when its organisation is left", async () => {
    const save = Promise.withResolvers<void>();
    bed.slowNextSave(save.promise);
    bed.recorder.schedule(TASK_ID);
    await vi.advanceTimersByTimeAsync(0);

    const leaving = bed.leave();
    save.resolve();
    await leaving;
    await vi.advanceTimersByTimeAsync(0);

    expect(bed.saves.map(({ orgId }) => orgId)).toEqual([ORG_ID]);
    expect(bed.storedOrgId()).toBeNull();
  });

  it("keeps following sessions after their tasks could not be read once", async () => {
    bed.recorder.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    bed.failNextSummaries();

    bed.changeSessionTwice();
    await vi.advanceTimersByTimeAsync(0);

    expect(bed.saves).toHaveLength(1);
  });

  it("announces a change of my unread sessions without sharing it", async () => {
    bed.recorder.schedule(TASK_ID);
    await vi.advanceTimersByTimeAsync(ACTIVITY_THROTTLE_MS);
    bed.show({ ...IDLE, unread: 1 });

    bed.recorder.schedule(TASK_ID);
    await vi.advanceTimersByTimeAsync(0);

    expect(bed.saves).toHaveLength(1);
    expect(bed.published.at(-1)).toEqual(new TaskActivityChangedEvent(TASK_ID));
    expect(bed.published).toHaveLength(3);
  });

  describe("when the host starts", () => {
    const FOLLOWED = [
      TASK_ID,
      "0190a3c2-7b1e-7c00-8000-000000000002",
      "0190a3c2-7b1e-7c00-8000-000000000003",
    ];

    beforeEach(() => {
      bed = recording(FOLLOWED);
    });

    it("records every task that has a session in one read, and announces to its organisation what changed", async () => {
      bed.recorder.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(0);

      expect([bed.reads(), bed.storeReads()]).toEqual([1, 1]);
      expect(bed.saves).toHaveLength(FOLLOWED.length);
      expect(bed.published).toEqual(
        FOLLOWED.map((taskId) => new TaskActivitySavedEvent(taskId, ORG_ID)),
      );

      bed.recorder.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(0);

      expect(bed.saves).toHaveLength(FOLLOWED.length);
      expect(bed.published).toHaveLength(FOLLOWED.length);
    });

    it("records a change that comes during that read after it, and announces it", async () => {
      const read = Promise.withResolvers<void>();
      bed.slowNextRead(read.promise);
      bed.recorder.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(0);
      bed.show({ ...IDLE, working: 1 });
      bed.recorder.schedule(TASK_ID);
      await vi.advanceTimersByTimeAsync(0);

      expect(bed.reads()).toBe(1);

      read.resolve();
      await vi.advanceTimersByTimeAsync(0);

      expect(bed.saves.map(({ shared }) => shared.working)).toEqual([
        0, 0, 0, 1,
      ]);
      expect(bed.published.at(-1)).toEqual(
        new TaskActivityChangedEvent(TASK_ID),
      );
    });

    it("removes the activity of a task deleted during that read", async () => {
      bed.recorder.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(0);
      const read = Promise.withResolvers<void>();
      bed.slowNextRead(read.promise);
      bed.recorder.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(0);

      bed.deleteTask();
      read.resolve();
      await vi.advanceTimersByTimeAsync(0);

      expect(bed.saves.slice(FOLLOWED.length)).toEqual(
        FOLLOWED.map(() => ({ orgId: ORG_ID, shared: IDLE, deleted: true })),
      );
    });

    it("records every task under Personal when its organisation is left during that read", async () => {
      const read = Promise.withResolvers<void>();
      bed.slowNextRead(read.promise);
      bed.recorder.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(0);

      await bed.leave();
      read.resolve();
      await vi.advanceTimersByTimeAsync(0);

      expect(bed.saves.map(({ orgId }) => orgId)).toEqual(
        FOLLOWED.map(() => PERSONAL_ID),
      );
    });

    it("forgets every activity that was being saved when its organisation is left", async () => {
      const save = Promise.withResolvers<void>();
      bed.slowNextSave(save.promise);
      bed.recorder.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(0);

      const leaving = bed.leave();
      await vi.advanceTimersByTimeAsync(0);
      save.resolve();
      await leaving;
      await vi.advanceTimersByTimeAsync(0);

      expect(bed.saves.map(({ orgId }) => orgId)).toEqual(
        FOLLOWED.map(() => ORG_ID),
      );
      expect(bed.storedOrgId()).toBeNull();
    });

    it("announces the first change after the start even when its activity reads the same", async () => {
      bed.recorder.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(0);

      bed.recorder.schedule(TASK_ID);
      await vi.advanceTimersByTimeAsync(0);

      expect(bed.published.at(-1)).toEqual(
        new TaskActivityChangedEvent(TASK_ID),
      );
    });
  });
});
