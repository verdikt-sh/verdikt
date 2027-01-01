import { setImmediate } from "node:timers/promises";

import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { SessionEventRepository } from "@repo/core/modules/session/database/session-event/session-event.repository";
import {
  SESSION_EVENT_REPOSITORY,
  type SessionEventRepositoryPort,
} from "@repo/core/modules/session/database/session-event/session-event.repository.port";
import { SESSION_DB } from "@repo/core/modules/session/database/session.tables";
import { SessionEventPayloadDomainService } from "@repo/core/modules/session/domain/services/session-event-payload/session-event-payload.domain-service";
import type { SessionEventAggregate } from "@repo/core/modules/session/domain/session-event/session-event.aggregate";
import type { SessionConversationPlace } from "@repo/core/modules/session/domain/session/session.types";
import {
  SESSION_EVENT_LOG_LIMITS,
  type SessionEventLogLimits,
} from "@repo/core/modules/session/services/session-event-log/session-event-log.config";
import {
  type SessionEventRecord,
  SessionEventLogService,
} from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import { agentProviderImports } from "@repo/core/test-utils/agent-provider-testing";
import {
  type CoreTestingModule,
  createCoreTestingModule,
} from "@repo/core/test-utils/core-testing";
import { startDatabaseUnderTest } from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const START = Date.parse("2026-11-16T10:00:00.000Z");

const DAY_MS = 86_400_000;

const STORAGE_UPKEEP_TIMER = 1;

const LIMITS: SessionEventLogLimits = {
  batch: 100,
  waitMs: 500,
  buffered: 1000,
  kept: 100_000,
  ceiling: 1_000_000,
  trimEvery: 1000,
};

class HeldRepository implements SessionEventRepositoryPort {
  public saves: number[] = [];
  public trims: number[] = [];
  private held: PromiseWithResolvers<void> | null = null;

  public constructor(private readonly real: SessionEventRepositoryPort) {}

  public hold(): void {
    this.held = Promise.withResolvers<void>();
  }

  public release(): void {
    this.held?.resolve();
    this.held = null;
  }

  public findAll(): Promise<SessionEventAggregate[]> {
    return this.real.findAll();
  }

  public getById(id: string): Promise<SessionEventAggregate | null> {
    return this.real.getById(id);
  }

  public async save(
    events: SessionEventAggregate | readonly SessionEventAggregate[],
  ): Promise<void> {
    this.saves.push(Array.isArray(events) ? events.length : 1);
    await this.held?.promise;
    await this.real.save(events);
  }

  public delete(event: SessionEventAggregate): Promise<boolean> {
    return this.real.delete(event);
  }

  public async deleteBeyond(
    limit: number,
    pinnedMonths: readonly string[],
  ): Promise<void> {
    this.trims.push(limit);
    await this.real.deleteBeyond(limit, pinnedMonths);
  }
}

const eventsBound = vi.fn<DeviceStorageService["eventsBound"]>();

function record(index: number): SessionEventRecord {
  return {
    sessionId: SESSION,
    conversationId: null,
    n: index + 1,
    event: "PreToolUse",
    status: "working",
    body: { tool_name: "Bash", command: "c".repeat(600) },
    bytes: 700,
    at: new Date(START + index),
  };
}

function at(minute: number): Date {
  return new Date(START + minute * 60_000);
}

async function lastReplies(
  log: SessionEventLogService,
  places: SessionConversationPlace[],
): Promise<unknown[]> {
  const heard = await log.lastRepliesOf(places);
  return heard.map(({ lastReplyAt }) => lastReplyAt);
}

async function boot(limits: Partial<SessionEventLogLimits> = {}): Promise<{
  module: TestingModule;
  log: SessionEventLogService;
  repository: HeldRepository;
  logger: CoreTestingModule["logger"];
}> {
  @Module({
    imports: agentProviderImports(),
    providers: [
      CoreDatabaseModule.provideTables(SESSION_DB),
      SessionEventRepository,
      {
        provide: SESSION_EVENT_REPOSITORY,
        useFactory: (real: SessionEventRepository) => new HeldRepository(real),
        inject: [SessionEventRepository],
      },
      { provide: SESSION_EVENT_LOG_LIMITS, useValue: { ...LIMITS, ...limits } },
      { provide: DeviceStorageService, useValue: { eventsBound } },
      SessionEventPayloadDomainService,
      SessionEventLogService,
    ],
  })
  class SessionEventLogFixtureModule {}

  const database = await startDatabaseUnderTest("sqlite");
  const { module, logger } = await createCoreTestingModule({
    dialect: database.dialect(),
    migrations: sqliteMigrations,
    env: { VERDIKT_HOST_ADAPTERS: "fake" },
    imports: [SessionEventLogFixtureModule],
  });
  await module.init();
  return {
    module,
    log: module.get(SessionEventLogService),
    repository: module.get<symbol, HeldRepository>(SESSION_EVENT_REPOSITORY),
    logger,
  };
}

async function settled(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) {
    await vi.advanceTimersByTimeAsync(0);
  }
}

async function heardBy(
  limits: Partial<SessionEventLogLimits>,
  events: [
    sessionId: string,
    conversationId: string | null,
    event: string,
    minute: number,
  ][],
): Promise<Awaited<ReturnType<typeof boot>>> {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const booted = await boot(limits);
  for (const [sessionId, conversationId, event, minute] of events) {
    booted.log.record({
      ...record(minute),
      sessionId,
      conversationId,
      event,
      at: at(minute),
    });
  }
  return booted;
}

function place(
  sessionId: string,
  given: Partial<SessionConversationPlace> = {},
): SessionConversationPlace {
  return {
    sessionId,
    taskId: "task",
    agent: "claude",
    stepIndex: null,
    conversationId: "first",
    conversationFile: null,
    startedAt: at(0),
    lastActiveAt: at(9),
    ...given,
  };
}

describe("SessionEventLogService", () => {
  const opened: TestingModule[] = [];

  beforeEach(() => {
    eventsBound.mockResolvedValue({ type: "latest", pinned: [] });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await Promise.all(opened.splice(0).map((module) => module.close()));
  });

  it("drops no event at all while the choices cannot be read", async () => {
    eventsBound.mockResolvedValue({ type: "unreadable" });

    const booted = await boot();
    opened.push(booted.module);

    expect(booted.repository.trims).toEqual([]);
  });

  it.each([
    { type: "age", days: 30, pinned: [] },
    { type: "held", pinned: [] },
  ] as const)(
    "drops no event for their number, short of the ceiling, when the bound is $type",
    async (bound) => {
      eventsBound.mockResolvedValue(bound);

      const booted = await boot();
      opened.push(booted.module);

      expect(booted.repository.trims).toEqual([1_000_000]);
    },
  );

  it("keeps only the most recent events when the host starts", async () => {
    const booted = await boot();
    opened.push(booted.module);

    expect(booted.repository.trims).toEqual([100_000]);
  });

  it("tells the moments of a session, oldest first, without what they carried", async () => {
    const booted = await boot();
    opened.push(booted.module);
    booted.log.record(record(0));
    booted.log.record({ ...record(1), sessionId: "another" });
    booted.log.record({ ...record(2), event: "Stop", status: "idle" });
    await booted.log.beforeApplicationShutdown();

    expect(await booted.log.momentsOf(SESSION)).toEqual([
      { event: "PreToolUse", status: "working", at: new Date(START) },
      { event: "Stop", status: "idle", at: new Date(START + 2) },
    ]);
  });

  it("tells the moments that still wait to be written, and those being written, once each", async () => {
    const booted = await boot({ batch: 2 });
    opened.push(booted.module);
    booted.repository.hold();
    booted.log.record({ ...record(0), event: "SessionStart" });
    booted.log.record({ ...record(1), event: "UserPromptSubmit" });
    booted.log.record({ ...record(2), event: "PreToolUse" });
    booted.log.record({ ...record(3), sessionId: "another" });

    const moments = await booted.log.momentsOf(SESSION);

    expect(moments.map(({ event }) => event)).toEqual([
      "SessionStart",
      "UserPromptSubmit",
      "PreToolUse",
    ]);
    booted.repository.release();
    await booted.log.beforeApplicationShutdown();
    expect(await booted.log.momentsOf(SESSION)).toEqual(moments);
  });

  it("tells only the last moments of a long session", async () => {
    const booted = await boot();
    opened.push(booted.module);
    for (let index = 0; index < 41; index += 1) {
      booted.log.record(record(index));
    }
    await booted.log.beforeApplicationShutdown();

    const moments = await booted.log.momentsOf(SESSION);

    expect(moments).toHaveLength(40);
    expect(moments[0]?.at).toEqual(new Date(START + 1));
  });

  it("writes 100 waiting events at once, without waiting for the timer", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const booted = await boot();
    opened.push(booted.module);

    for (let index = 0; index < 100; index += 1) {
      booted.log.record(record(index));
    }
    await settled();

    expect(booted.repository.saves).toEqual([100]);
    expect(vi.getTimerCount()).toBe(STORAGE_UPKEEP_TIMER);
    const written = await booted.repository.findAll();
    expect(written).toHaveLength(100);
    expect(written[0]).toMatchObject({
      sessionId: SESSION,
      n: 1,
      event: "PreToolUse",
      status: "working",
      payloadBytes: 700,
      payload: {
        tool_name: "Bash",
        command: `${"c".repeat(512)}… (88 more characters)`,
      },
    });
  });

  it("writes fewer events 500 ms after the first one waits", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const booted = await boot();
    opened.push(booted.module);

    booted.log.record(record(0));
    await vi.advanceTimersByTimeAsync(300);
    booted.log.record(record(1));
    await vi.advanceTimersByTimeAsync(199);
    expect(booted.repository.saves).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    await settled();

    expect(booted.repository.saves).toEqual([2]);
    expect(await booted.repository.findAll()).toHaveLength(2);
  });

  it("holds no timer while nothing waits", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const booted = await boot();
    opened.push(booted.module);

    expect(vi.getTimerCount()).toBe(STORAGE_UPKEEP_TIMER);
    booted.log.record(record(0));
    expect(vi.getTimerCount()).toBe(STORAGE_UPKEEP_TIMER + 1);
    await vi.advanceTimersByTimeAsync(500);
    await settled();

    expect(vi.getTimerCount()).toBe(STORAGE_UPKEEP_TIMER);
  });

  it("drops the oldest events beyond 1000 waiting while a write is slow, and says how many", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const booted = await boot();
    opened.push(booted.module);
    booted.repository.hold();

    for (let index = 0; index < 100; index += 1) {
      booted.log.record(record(index));
    }
    for (let index = 100; index < 1150; index += 1) {
      booted.log.record(record(index));
    }
    booted.repository.release();
    await settled();

    expect(booted.repository.saves).toEqual([100, 1000]);
    const written = await booted.repository.findAll();
    expect(written.map((event) => event.n).slice(99, 101)).toEqual([100, 151]);
    expect(
      booted.logger.entries.find((entry) => entry.level === "warn"),
    ).toMatchObject({
      message: "session events were dropped while the log was busy",
      fields: { count: 50 },
    });
  });

  it("keeps only the most recent events after each 1000 written", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const booted = await boot({ kept: 150, trimEvery: 200 });
    opened.push(booted.module);

    for (let index = 0; index < 200; index += 1) {
      booted.log.record(record(index));
    }
    await settled();

    expect(booted.repository.trims).toEqual([150, 150]);
    const kept = await booted.repository.findAll();
    expect(kept).toHaveLength(150);
    expect(kept[0]?.n).toBe(51);
  });

  it("writes what still waits when the host stops", async () => {
    const booted = await boot();
    opened.push(booted.module);
    booted.log.record(record(0));
    booted.log.record(record(1));
    expect(await booted.repository.findAll()).toHaveLength(0);

    await booted.log.beforeApplicationShutdown();
    booted.log.record(record(2));

    expect(await booted.repository.findAll()).toHaveLength(2);
  });

  it("stops only once the write under way ends, then writes what came during it", async () => {
    const booted = await boot({ batch: 2 });
    opened.push(booted.module);
    booted.repository.hold();
    booted.log.record(record(0));
    booted.log.record(record(1));
    booted.log.record(record(2));

    const stopped = booted.log.beforeApplicationShutdown();
    await setImmediate();
    const savesDuringTheWrite = [...booted.repository.saves];
    booted.repository.release();
    await stopped;

    expect(savesDuringTheWrite).toEqual([2]);
    expect(await booted.repository.findAll()).toHaveLength(3);
  });

  it("deletes the oldest events once each time enough of them were written, not at every write after", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const booted = await boot({ batch: 1, trimEvery: 3 });
    opened.push(booted.module);

    for (let index = 0; index < 5; index += 1) {
      booted.log.record(record(index));
      await settled();
    }

    expect(booted.repository.saves).toEqual([1, 1, 1, 1, 1]);
    expect(booted.repository.trims).toEqual([100_000, 100_000]);
  });

  it("says each run of dropped events once, with its own count", async () => {
    const booted = await boot({ batch: 1, buffered: 1 });
    opened.push(booted.module);
    booted.repository.hold();
    for (let index = 0; index < 4; index += 1) {
      booted.log.record(record(index));
    }
    booted.repository.release();
    await vi.waitFor(() => {
      expect(booted.repository.saves).toHaveLength(2);
    });
    await booted.log.beforeApplicationShutdown();

    expect(
      booted.logger.entries
        .filter((entry) => entry.level === "warn")
        .map((entry) => entry.fields),
    ).toEqual([expect.objectContaining({ count: 2 })]);
  });

  it("counts the events that arrive once it closed, and warns once with their count", async () => {
    const booted = await boot();
    opened.push(booted.module);
    await booted.log.beforeApplicationShutdown();

    booted.log.record(record(0));
    booted.log.record(record(1));
    booted.log.onApplicationShutdown();

    expect(await booted.repository.findAll()).toHaveLength(0);
    expect(
      booted.logger.entries.filter((entry) => entry.level === "warn"),
    ).toEqual([
      expect.objectContaining({
        message: "session events arrived after the log closed and were lost",
        fields: expect.objectContaining({ count: 2 }),
      }),
    ]);
  });

  it("measures the size of a body given without one", async () => {
    const booted = await boot();
    opened.push(booted.module);
    const body = { code: 1, signal: null, error: "é" };

    booted.log.record({ ...record(0), body, bytes: null });
    await booted.log.beforeApplicationShutdown();

    const [written] = await booted.repository.findAll();
    expect(written?.payloadBytes).toBe(Buffer.byteLength(JSON.stringify(body)));
  });

  it("logs a batch it could not write, and keeps going", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const booted = await boot();
    opened.push(booted.module);

    for (let index = 0; index < 100; index += 1) {
      booted.log.record({ ...record(index), at: new Date(Number.NaN) });
    }
    await settled();
    for (let index = 0; index < 100; index += 1) {
      booted.log.record(record(index));
    }
    await settled();

    expect(booted.logger.messages("error")).toContain(
      "a batch of session events could not be written",
    );
    expect(await booted.repository.findAll()).toHaveLength(100);
  });

  describe("the last reply of a conversation", () => {
    it("is the last sign of one in that conversation, one still to write included", async () => {
      const { log, module } = await heardBy({}, [
        ["replied", "first", "Stop", 1],
        ["replied", "first", "Stop", 2],
        ["replied", "second", "UserPromptSubmit", 3],
        ["cut", "first", "UserPromptSubmit", 1],
        ["cut", "first", "PreToolUse", 2],
        ["again", "first", "Stop", 1],
      ]);
      opened.push(module);
      await vi.advanceTimersByTimeAsync(LIMITS.waitMs);
      await settled();
      log.record({
        ...record(4),
        sessionId: "again",
        conversationId: "first",
        event: "Stop",
        at: at(4),
      });

      expect(
        await lastReplies(log, [
          place("replied"),
          place("replied", { conversationId: "second" }),
          place("cut"),
          place("again"),
        ]),
      ).toEqual([at(2), "never", at(2), at(4)]);
    });

    it("tells apart the last end of a reply from a later sign of one", async () => {
      const { log, module } = await heardBy({}, [
        ["working", "first", "Stop", 1],
        ["working", "first", "PostToolUse", 2],
        ["cut", "first", "PostToolUse", 1],
      ]);
      opened.push(module);

      const waiting = await log.lastRepliesOf([place("working"), place("cut")]);
      await vi.advanceTimersByTimeAsync(LIMITS.waitMs);
      await settled();

      expect(waiting).toMatchObject([
        { lastReplyAt: at(2), lastEndAt: at(1) },
        { lastReplyAt: at(1), lastEndAt: null },
      ]);
      expect(await log.lastRepliesOf([place("working"), place("cut")])).toEqual(
        waiting,
      );
    });

    it("is never for a session only opened, whatever else was heard, a step of any agent included, but unknown for an agent this app does not have", async () => {
      const { log, module } = await heardBy({}, [
        ["opened", null, "StatusReport", 1],
        ["opened", "first", "SessionEnd", 2],
        ["opened", "first", "ProcessExit", 2],
      ]);
      opened.push(module);
      await vi.advanceTimersByTimeAsync(LIMITS.waitMs);
      await settled();

      expect(
        await lastReplies(log, [
          place("opened"),
          place("silent"),
          place("codex", { agent: "codex", stepIndex: 1 }),
          place("gone", { agent: "gone" }),
        ]),
      ).toEqual(["never", "never", "never", "unknown"]);
    });

    it("is unknown for a session older than the days the events are kept", async () => {
      eventsBound.mockResolvedValue({
        type: "age",
        days: 30,
        pinned: [],
      });
      const { log, module } = await heardBy({}, [
        ["other", "first", "Stop", 1],
      ]);
      opened.push(module);
      await vi.advanceTimersByTimeAsync(LIMITS.waitMs);
      await settled();

      expect(
        await lastReplies(log, [
          place("silent", { startedAt: new Date(START - 60 * DAY_MS) }),
        ]),
      ).toEqual(["unknown"]);
    });

    it("is unknown for a session of the months between a pinned one and the latest events", async () => {
      eventsBound.mockResolvedValue({
        type: "latest",
        pinned: ["no-task:2026-01"],
      });
      const { log, module } = await heardBy({ kept: 2, trimEvery: 1 }, [
        ["pinned", "first", "Stop", -300 * 24 * 60],
        ["old", "first", "Stop", 1],
        ["new", "first", "UserPromptSubmit", 5],
        ["new", "first", "SessionEnd", 6],
      ]);
      opened.push(module);
      await vi.advanceTimersByTimeAsync(LIMITS.waitMs);
      await settled();

      expect(
        await lastReplies(log, [
          place("pinned"),
          place("lost", { startedAt: at(2) }),
          place("new", { startedAt: at(5) }),
        ]),
      ).toEqual([at(-300 * 24 * 60), "unknown", "never"]);
    });

    it("is unknown once the log no longer goes back to the start of the session", async () => {
      const { log, module } = await heardBy({ kept: 2, trimEvery: 1 }, [
        ["old", "first", "Stop", 1],
        ["new", "first", "UserPromptSubmit", 5],
        ["new", "first", "SessionEnd", 6],
      ]);
      opened.push(module);
      await vi.advanceTimersByTimeAsync(LIMITS.waitMs);
      await settled();

      expect(
        await lastReplies(log, [
          place("old"),
          place("new", { startedAt: at(5) }),
        ]),
      ).toEqual(["unknown", "never"]);
    });
  });
});
