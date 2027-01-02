import type { EventBus } from "@nestjs/cqrs";
import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";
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
  ACTIVITY_SHOWN_MS,
  ACTIVITY_THROTTLE_MS,
  TaskActivityRecorderService,
} from "@repo/core/modules/task-activity/services/task-activity-recorder/task-activity-recorder.service";
import { TaskSavedEvent } from "@repo/core/modules/task/domain/task/task-saved.event";
import type {
  TaskService,
  TaskSummary,
} from "@repo/core/modules/task/task.service";
import { ToolQuestionClosedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-closed.event";
import { ToolQuestionOpenedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-opened.event";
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

const TURNS_TO_SETTLE = 10;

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
  readIds: () => string[][];
  refuse: (taskId: string) => void;
  warned: () => unknown[];
  slowNextRead: (until: Promise<void>) => void;
  failNextRead: () => void;
  deleteTask: () => void;
  failNextSummaries: () => void;
  changeSessionTwice: () => void;
  slowNextSave: (until: Promise<void>) => void;
  leave: () => Promise<void>;
  storedOrgId: () => string | null;
  storedOrgIds: () => string[];
}

function recording(followed: readonly string[] = []): Recording {
  let live = IDLE;
  let reads = 0;
  let slow: Promise<void> | null = null;
  let readFails = false;
  let storeReads = 0;
  const readIds: string[][] = [];
  const refused = new Set<string>();
  const logger = new FakeLoggerAdapter();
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
  const tasks: Pick<TaskService, "sharingsOf" | "summaries"> = {
    sharingsOf: (taskIds) =>
      Promise.resolve(
        new Map(
          deleted ? [] : taskIds.map((id) => [id, { ...SHARING, orgId }]),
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
      readIds.push([...taskIds]);
      const seen = live;
      const until = slow;
      slow = null;
      if (until !== null) {
        await until;
      }
      if (readFails) {
        readFails = false;
        throw new Error("database is locked");
      }
      return new Map(taskIds.map((id) => [id, seen]));
    },
  };
  const store: TaskActivityRepositoryPort = {
    findAll: () => Promise.resolve([...stored.values()].map(copyOf)),
    findByIds: (ids) => {
      storeReads += 1;
      return Promise.resolve(
        ids.flatMap((id) => stored.get(id) ?? []).map(copyOf),
      );
    },
    getById: (id) => Promise.resolve(stored.get(id) ?? null),
    save: async (written) => {
      const until = slowSave;
      slowSave = null;
      if (until !== null) {
        await until;
      }
      const activities =
        written instanceof TaskActivityAggregate ? [written] : written;
      if (activities.some(({ id }) => refused.has(id))) {
        throw new Error("refused");
      }
      for (const activity of activities) {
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
    new LoggingService(logger),
  );
  return {
    recorder,
    reads: () => reads,
    storeReads: () => storeReads,
    readIds: () => readIds,
    refuse: (taskId) => {
      refused.add(taskId);
    },
    warned: () =>
      logger.entries
        .filter(({ level }) => level === "warn")
        .map(({ message, fields }) => [message, fields?.taskId]),
    saves,
    published,
    show: (activity) => {
      live = activity;
    },
    slowNextRead: (until) => {
      slow = until;
    },
    failNextRead: () => {
      readFails = true;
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
    storedOrgIds: () => [...stored.values()].map((each) => each.orgId),
  };
}

async function pass(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  for (let turn = 0; turn < TURNS_TO_SETTLE; turn += 1) {
    await eventLoopTurn();
  }
}

describe("TaskActivityRecorderService", () => {
  let bed: Recording;

  function announcements(): readonly (readonly string[])[] {
    return bed.published.flatMap((event) =>
      event instanceof TaskActivityChangedEvent ? [event.taskIds] : [],
    );
  }

  function change(activity: TaskActivity, taskId = TASK_ID): void {
    bed.show(activity);
    bed.recorder.schedule(taskId);
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    bed = recording();
  });

  afterEach(() => {
    void bed.recorder.beforeApplicationShutdown();
    vi.useRealTimers();
  });

  it("records a task at once, and once more after the throttle when it changed meanwhile", async () => {
    bed.recorder.schedule(TASK_ID);
    bed.recorder.schedule(TASK_ID);
    bed.recorder.schedule(TASK_ID);
    await pass(0);

    expect(bed.reads()).toBe(1);

    await pass(ACTIVITY_THROTTLE_MS);

    expect(bed.reads()).toBe(2);

    await pass(ACTIVITY_THROTTLE_MS);

    expect(bed.reads()).toBe(2);
  });

  it("reads the task of a step again when a tool asks the user, and once it is answered", async () => {
    const { recorder, readIds } = recording();
    const props = {
      questionId: "question",
      caller: {
        kind: "flow",
        taskId: TASK_ID,
        runId: "run",
        stepSeq: 1,
        attempt: 0,
        flow: "ship",
      },
    } as const;

    recorder.handle(new ToolQuestionOpenedEvent({ ...props, request: "Run?" }));
    await vi.advanceTimersByTimeAsync(ACTIVITY_THROTTLE_MS);
    recorder.handle(new ToolQuestionClosedEvent(props));
    await vi.advanceTimersByTimeAsync(ACTIVITY_THROTTLE_MS);

    expect(readIds()).toEqual([[TASK_ID], [TASK_ID]]);
  });

  it("saves and announces the shared activity only when it changed", async () => {
    bed.recorder.schedule(TASK_ID);
    await pass(ACTIVITY_THROTTLE_MS);

    expect(bed.saves).toHaveLength(1);
    expect(bed.published).toEqual([
      new TaskActivitySavedEvent([TASK_ID], ORG_ID),
      new TaskActivityChangedEvent([TASK_ID]),
    ]);

    bed.recorder.schedule(TASK_ID);
    await pass(ACTIVITY_THROTTLE_MS);

    expect(bed.saves).toHaveLength(1);
    expect(bed.published).toHaveLength(2);
  });

  it("removes the activity of a deleted task, and announces it to its organisation", async () => {
    bed.recorder.schedule(TASK_ID);
    await pass(ACTIVITY_THROTTLE_MS);
    const announced = bed.published.length;

    bed.deleteTask();
    bed.recorder.schedule(TASK_ID);
    await pass(0);

    expect(bed.published.slice(announced)).toEqual([
      new TaskActivitySavedEvent([TASK_ID], ORG_ID),
    ]);
    expect(bed.saves.map(({ deleted }) => deleted)).toEqual([false, true]);
  });

  it("records a task's activity one at a time, the last change last", async () => {
    const read = Promise.withResolvers<void>();
    bed.slowNextRead(read.promise);
    bed.recorder.schedule(TASK_ID);
    await pass(0);
    bed.show({ ...IDLE, working: 1 });
    bed.recorder.schedule(TASK_ID);
    await pass(ACTIVITY_THROTTLE_MS);

    expect(bed.reads()).toBe(1);

    read.resolve();
    await pass(0);

    expect(bed.saves.map(({ shared }) => shared.working)).toEqual([0, 1]);
  });

  it("records a task under Personal when its organisation is left while its sessions are read", async () => {
    const read = Promise.withResolvers<void>();
    bed.slowNextRead(read.promise);
    bed.recorder.schedule(TASK_ID);
    await pass(0);

    await bed.leave();
    read.resolve();
    await pass(0);

    expect(bed.saves.map(({ orgId }) => orgId)).toEqual([PERSONAL_ID]);
  });

  it("forgets an activity that was being saved when its organisation is left", async () => {
    const save = Promise.withResolvers<void>();
    bed.slowNextSave(save.promise);
    bed.recorder.schedule(TASK_ID);
    await pass(0);

    const leaving = bed.leave();
    save.resolve();
    await leaving;
    await pass(0);

    expect(bed.saves.map(({ orgId }) => orgId)).toEqual([ORG_ID]);
    expect(bed.storedOrgId()).toBeNull();
  });

  it("keeps following sessions after their tasks could not be read once", async () => {
    bed.recorder.onApplicationBootstrap();
    await pass(0);
    bed.failNextSummaries();

    bed.changeSessionTwice();
    await pass(0);

    expect(bed.saves).toHaveLength(1);
  });

  it("announces a change of my unread sessions without sharing it", async () => {
    bed.recorder.schedule(TASK_ID);
    await pass(ACTIVITY_THROTTLE_MS);
    bed.show({ ...IDLE, unread: 1 });

    bed.recorder.schedule(TASK_ID);
    await pass(0);

    expect(bed.saves).toHaveLength(1);
    expect(bed.published.at(-1)).toEqual(
      new TaskActivityChangedEvent([TASK_ID]),
    );
    expect(bed.published).toHaveLength(3);
  });

  describe("when a task changes again within the three seconds", () => {
    const WORKING = { ...IDLE, working: 1 };
    const ASKING = { ...IDLE, needsInput: 1 };

    beforeEach(async () => {
      change(WORKING);
      await pass(0);
    });

    it("announces the change at once, and keeps it after the pause only", async () => {
      change(ASKING);
      await pass(ACTIVITY_SHOWN_MS);

      expect(announcements()).toEqual([[TASK_ID], [TASK_ID]]);
      expect(bed.saves.map(({ shared }) => shared)).toEqual([WORKING]);

      await pass(ACTIVITY_THROTTLE_MS);

      expect(announcements()).toHaveLength(2);
      expect(bed.saves.map(({ shared }) => shared)).toEqual([WORKING, ASKING]);
    });

    it("announces nothing when the task is back to what its card shows", async () => {
      change(ASKING);
      change(WORKING);
      await pass(ACTIVITY_SHOWN_MS);
      await pass(ACTIVITY_THROTTLE_MS);

      expect(announcements()).toHaveLength(1);
      expect(bed.saves).toHaveLength(1);
    });

    it("keeps one write per pause and a bounded number of reads through a burst of changes, and the last one wins", async () => {
      const before = bed.reads();
      for (let at = 0; at < ACTIVITY_THROTTLE_MS; at += 5) {
        change({ ...IDLE, sessions: at });
        await vi.advanceTimersByTimeAsync(5);
        await eventLoopTurn();
      }
      change(ASKING);
      await pass(ACTIVITY_SHOWN_MS);

      expect(bed.reads() - before).toBeLessThanOrEqual(
        ACTIVITY_THROTTLE_MS / ACTIVITY_SHOWN_MS + 2,
      );
      expect(bed.saves.length).toBeLessThanOrEqual(2);

      await pass(ACTIVITY_THROTTLE_MS);

      expect(bed.saves.at(-1)?.shared).toEqual(ASKING);
      expect(bed.saves.length).toBeLessThanOrEqual(3);
    });

    it("reads the changes of many tasks together", async () => {
      const other = "0190a3c2-7b1e-7c00-8000-000000000002";
      change(WORKING, other);
      await pass(0);
      const before = bed.reads();

      change(ASKING);
      change(ASKING, other);
      await pass(ACTIVITY_SHOWN_MS);

      expect(bed.reads()).toBe(before + 1);
      expect(announcements().at(-1)).toEqual([TASK_ID, other]);
    });

    it("announces a change that comes while the last one is read, after it", async () => {
      const read = Promise.withResolvers<void>();
      bed.slowNextRead(read.promise);
      change(ASKING);
      await pass(ACTIVITY_SHOWN_MS);
      change(WORKING);
      await pass(ACTIVITY_SHOWN_MS);

      expect(announcements()).toHaveLength(1);

      read.resolve();
      await pass(0);

      expect(announcements()).toHaveLength(3);
    });

    it("keeps the change after the pause when it could not be read to be shown", async () => {
      bed.failNextRead();
      change(ASKING);
      await pass(ACTIVITY_SHOWN_MS);

      expect(bed.warned()).toEqual([
        ["the activity of tasks could not be shown", undefined],
      ]);

      await pass(ACTIVITY_THROTTLE_MS);

      expect(announcements()).toHaveLength(2);
      expect(bed.saves.at(-1)?.shared).toEqual(ASKING);
    });

    it("writes nothing but the removal of a task deleted meanwhile", async () => {
      change(ASKING);
      await pass(ACTIVITY_SHOWN_MS);
      bed.deleteTask();
      bed.recorder.schedule(TASK_ID);
      await pass(ACTIVITY_THROTTLE_MS);

      expect(bed.saves.map(({ deleted }) => deleted)).toEqual([false, true]);
      expect(announcements()).toHaveLength(2);
    });

    it("keeps nothing under an organisation left meanwhile", async () => {
      change(ASKING);
      await pass(ACTIVITY_SHOWN_MS);

      expect(announcements()).toHaveLength(2);

      await bed.leave();
      await pass(ACTIVITY_THROTTLE_MS);

      expect(bed.saves.map(({ orgId }) => orgId)).toEqual([
        ORG_ID,
        PERSONAL_ID,
      ]);
      expect(bed.storedOrgIds()).toEqual([PERSONAL_ID]);
    });

    it("announces and writes nothing more once the host stops", async () => {
      change(ASKING);
      await bed.recorder.beforeApplicationShutdown();
      await pass(ACTIVITY_THROTTLE_MS);

      expect(announcements()).toHaveLength(1);
      expect(bed.saves).toHaveLength(1);
    });
  });

  it("announces a change that could not be saved", async () => {
    bed.refuse(TASK_ID);
    bed.recorder.schedule(TASK_ID);
    await pass(0);
    await pass(ACTIVITY_SHOWN_MS);

    expect(bed.saves).toEqual([]);
    expect(bed.published).toEqual([new TaskActivityChangedEvent([TASK_ID])]);
  });

  describe("when the host starts with many tasks", () => {
    const MANY = Array.from(
      { length: 250 },
      (_, index) =>
        `0190a3c2-7b1e-7c00-8000-${String(index + 1).padStart(12, "0")}`,
    );
    const LAST = MANY.at(-1) ?? "";

    beforeEach(() => {
      bed = recording(MANY);
    });

    it("records them in batches of a hundred, each announced once to its organisation", async () => {
      bed.recorder.onApplicationBootstrap();
      await pass(0);

      expect(bed.readIds()).toEqual([
        MANY.slice(0, 100),
        MANY.slice(100, 200),
        MANY.slice(200),
      ]);
      expect(bed.published).toEqual(
        bed.readIds().map((ids) => new TaskActivitySavedEvent(ids, ORG_ID)),
      );
    });

    it("keeps the other tasks of a batch when one of them cannot be kept, and says which one", async () => {
      const [, broken = ""] = MANY;
      bed.refuse(broken);

      bed.recorder.onApplicationBootstrap();
      await vi.waitFor(async () => {
        await pass(0);
        expect(bed.saves).toHaveLength(MANY.length - 1);
      });

      expect(bed.warned()).toEqual([
        ["the activity of a task could not be recorded", broken],
      ]);
    });

    it("records a task changed during a batch in the next one, before those still waiting", async () => {
      const read = Promise.withResolvers<void>();
      bed.slowNextRead(read.promise);
      bed.recorder.onApplicationBootstrap();
      await pass(0);

      bed.recorder.schedule(LAST);
      read.resolve();
      await pass(0);

      expect(bed.readIds()[1]).toEqual([LAST, ...MANY.slice(100, 199)]);
      expect(bed.readIds().flat()).toHaveLength(MANY.length);
    });

    it("keeps nothing under an organisation left while a whole batch is being saved, and records the next ones under Personal", async () => {
      const save = Promise.withResolvers<void>();
      bed.slowNextSave(save.promise);
      bed.recorder.onApplicationBootstrap();
      await pass(0);

      const leaving = bed.leave();
      await pass(0);
      save.resolve();
      await leaving;
      await pass(0);

      expect(bed.saves).toHaveLength(MANY.length);
      expect(bed.storedOrgIds()).toEqual(
        MANY.slice(100).map(() => PERSONAL_ID),
      );
    });

    it("records again under Personal the tasks of a batch that failed while its organisation was left", async () => {
      const [broken = "", ...others] = MANY;
      const save = Promise.withResolvers<void>();
      bed.refuse(broken);
      bed.slowNextSave(save.promise);
      bed.recorder.onApplicationBootstrap();
      await pass(0);

      const leaving = bed.leave();
      await pass(0);
      save.resolve();
      await leaving;

      await vi.waitFor(async () => {
        await pass(0);
        expect(bed.storedOrgIds()).toEqual(others.map(() => PERSONAL_ID));
      });
    });

    it("stops between two batches when the host stops, and records the rest at the next start", async () => {
      const read = Promise.withResolvers<void>();
      bed.slowNextRead(read.promise);
      bed.recorder.onApplicationBootstrap();
      await pass(0);

      const stopped = bed.recorder.beforeApplicationShutdown();
      read.resolve();
      await pass(0);
      await stopped;

      expect(bed.saves).toHaveLength(100);
      expect(bed.reads()).toBe(1);
    });
  });

  it("announces the changes of many tasks at once", async () => {
    const changed = [TASK_ID, "0190a3c2-7b1e-7c00-8000-000000000002"];

    bed.recorder.handle(new TaskSavedEvent(changed));
    await pass(0);

    expect(bed.reads()).toBe(1);
    expect(bed.published).toEqual([
      new TaskActivitySavedEvent(changed, ORG_ID),
      new TaskActivityChangedEvent(changed),
    ]);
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
      await pass(0);

      expect([bed.reads(), bed.storeReads()]).toEqual([1, 1]);
      expect(bed.saves).toHaveLength(FOLLOWED.length);
      expect(bed.published).toEqual([
        new TaskActivitySavedEvent(FOLLOWED, ORG_ID),
      ]);

      bed.recorder.onApplicationBootstrap();
      await pass(0);

      expect(bed.saves).toHaveLength(FOLLOWED.length);
      expect(bed.published).toHaveLength(1);
    });

    it("records a change that comes during that read after it, and announces it", async () => {
      const read = Promise.withResolvers<void>();
      bed.slowNextRead(read.promise);
      bed.recorder.onApplicationBootstrap();
      await pass(0);
      bed.show({ ...IDLE, working: 1 });
      bed.recorder.schedule(TASK_ID);
      await pass(0);

      expect(bed.reads()).toBe(1);

      read.resolve();
      await pass(0);

      expect(bed.saves.map(({ shared }) => shared.working)).toEqual([
        0, 0, 0, 1,
      ]);
      expect(bed.published.at(-1)).toEqual(
        new TaskActivityChangedEvent([TASK_ID]),
      );
    });

    it("removes the activity of a task deleted during that read", async () => {
      bed.recorder.onApplicationBootstrap();
      await pass(0);
      const read = Promise.withResolvers<void>();
      bed.slowNextRead(read.promise);
      bed.recorder.onApplicationBootstrap();
      await pass(0);

      bed.deleteTask();
      read.resolve();
      await pass(0);

      expect(bed.saves.slice(FOLLOWED.length)).toEqual(
        FOLLOWED.map(() => ({ orgId: ORG_ID, shared: IDLE, deleted: true })),
      );
    });

    it("records every task under Personal when its organisation is left during that read", async () => {
      const read = Promise.withResolvers<void>();
      bed.slowNextRead(read.promise);
      bed.recorder.onApplicationBootstrap();
      await pass(0);

      await bed.leave();
      read.resolve();
      await pass(0);

      expect(bed.saves.map(({ orgId }) => orgId)).toEqual(
        FOLLOWED.map(() => PERSONAL_ID),
      );
    });

    it("forgets every activity that was being saved when its organisation is left", async () => {
      const save = Promise.withResolvers<void>();
      bed.slowNextSave(save.promise);
      bed.recorder.onApplicationBootstrap();
      await pass(0);

      const leaving = bed.leave();
      await pass(0);
      save.resolve();
      await leaving;
      await pass(0);

      expect(bed.saves.map(({ orgId }) => orgId)).toEqual(
        FOLLOWED.map(() => ORG_ID),
      );
      expect(bed.storedOrgId()).toBeNull();
    });

    it("announces the first change after the start even when its activity reads the same", async () => {
      bed.recorder.onApplicationBootstrap();
      await pass(0);

      bed.recorder.schedule(TASK_ID);
      await pass(0);

      expect(bed.published.at(-1)).toEqual(
        new TaskActivityChangedEvent([TASK_ID]),
      );
    });
  });
});
