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
import type { TaskActivityReadService } from "@repo/core/modules/task-activity/services/task-activity-read/task-activity-read.service";
import {
  ACTIVITY_THROTTLE_MS,
  TaskActivityRecorderService,
} from "@repo/core/modules/task-activity/services/task-activity-recorder/task-activity-recorder.service";
import type { TaskService } from "@repo/core/modules/task/task.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const ORG_ID = "0193f5a0-7c1e-7a00-8000-000000000001";

const IDLE: TaskActivity = {
  flow: null,
  sessions: 1,
  working: 0,
  needsInput: 0,
  failed: 0,
  unread: 0,
};

interface Saved {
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
  slowNextRead: (until: Promise<void>) => void;
  deleteTask: () => void;
}

function recording(): Recording {
  let live = IDLE;
  let reads = 0;
  let slow: Promise<void> | null = null;
  let stored: TaskActivityAggregate | null = null;
  let deleted = false;
  const saves: Saved[] = [];
  const published: unknown[] = [];
  const tasks: Pick<TaskService, "sharingOf" | "summaries"> = {
    sharingOf: () =>
      Promise.resolve(
        deleted
          ? null
          : {
              orgId: ORG_ID,
              owner: "0190a3c2-7b1e-7c00-8000-0000000000e1",
              visibility: "organization",
            },
      ),
    summaries: () => Promise.resolve([]),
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
    findAll: () => Promise.resolve(stored === null ? [] : [copyOf(stored)]),
    getById: () => Promise.resolve(stored === null ? null : copyOf(stored)),
    save: (written) => {
      for (const activity of written instanceof TaskActivityAggregate
        ? [written]
        : written) {
        saves.push({
          shared: activity.shared,
          deleted: activity.deletedAt !== null,
        });
        stored = copyOf(activity);
      }
      return Promise.resolve();
    },
    delete: () => {
      const had = stored !== null;
      stored = null;
      return Promise.resolve(had);
    },
    forgetOrganisation: () => Promise.resolve(),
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
  const recorder = new TaskActivityRecorderService(
    tasks as TaskService,
    {} as SessionService,
    reader as TaskActivityReadService,
    store,
    new TaskActivityDomainService(),
    clock as ClockService,
    events as EventBus,
    new LoggingService(new FakeLoggerAdapter()),
  );
  return {
    recorder,
    reads: () => reads,
    saves,
    published,
    show: (activity) => {
      live = activity;
    },
    slowNextRead: (until) => {
      slow = until;
    },
    deleteTask: () => {
      deleted = true;
    },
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
});
