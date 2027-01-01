import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { SessionEventRepository } from "@repo/core/modules/session/database/session-event/session-event.repository";
import { SESSION_EVENT_REPOSITORY } from "@repo/core/modules/session/database/session-event/session-event.repository.port";
import { SESSION_DB } from "@repo/core/modules/session/database/session.tables";
import { ConversationHoldDomainService } from "@repo/core/modules/session/domain/services/conversation-hold/conversation-hold.domain-service";
import { SessionEventPayloadDomainService } from "@repo/core/modules/session/domain/services/session-event-payload/session-event-payload.domain-service";
import type { SessionConversationPlace } from "@repo/core/modules/session/domain/session/session.types";
import { ConversationHoldService } from "@repo/core/modules/session/services/conversation-hold/conversation-hold.service";
import {
  DEFAULT_SESSION_EVENT_LOG_LIMITS,
  SESSION_EVENT_LOG_LIMITS,
} from "@repo/core/modules/session/services/session-event-log/session-event-log.config";
import {
  type SessionEventRecord,
  SessionEventLogService,
} from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import { agentProviderImports } from "@repo/core/test-utils/agent-provider-testing";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { startDatabaseUnderTest } from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const START = Date.parse("2026-11-16T10:00:00.000Z");

type Heard = [
  sessionId: string,
  conversationId: string,
  event: string,
  minute: number,
  body?: object,
];

@Module({
  imports: agentProviderImports(),
  providers: [
    CoreDatabaseModule.provideTables(SESSION_DB),
    { provide: SESSION_EVENT_REPOSITORY, useClass: SessionEventRepository },
    {
      provide: SESSION_EVENT_LOG_LIMITS,
      useValue: DEFAULT_SESSION_EVENT_LOG_LIMITS,
    },
    {
      provide: DeviceStorageService,
      useValue: {
        eventsBound: () => Promise.resolve({ type: "latest", pinned: [] }),
      },
    },
    SessionEventPayloadDomainService,
    SessionEventLogService,
    ConversationHoldDomainService,
    ConversationHoldService,
  ],
})
class ConversationHoldFixtureModule {}

function at(minute: number): Date {
  return new Date(START + minute * 60_000);
}

function heard([
  sessionId,
  conversationId,
  event,
  minute,
  body = {},
]: Heard): SessionEventRecord {
  return {
    sessionId,
    conversationId,
    n: Math.trunc(minute),
    event,
    status: "working",
    body,
    bytes: null,
    at: at(minute),
  };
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

async function heardBy(events: Heard[]): Promise<{
  module: TestingModule;
  log: SessionEventLogService;
  service: ConversationHoldService;
}> {
  const database = await startDatabaseUnderTest("sqlite");
  const { module } = await createCoreTestingModule({
    dialect: database.dialect(),
    migrations: sqliteMigrations,
    env: { VERDIKT_HOST_ADAPTERS: "fake" },
    imports: [ConversationHoldFixtureModule],
  });
  await module.init();
  const log = module.get(SessionEventLogService);
  for (const event of events) {
    log.record(heard(event));
  }
  return { module, log, service: module.get(ConversationHoldService) };
}

async function written(module: TestingModule, count: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(DEFAULT_SESSION_EVENT_LOG_LIMITS.waitMs);
  const events = module.get<symbol, SessionEventRepository>(
    SESSION_EVENT_REPOSITORY,
  );
  await vi.waitFor(async () => {
    expect(await events.findAll()).toHaveLength(count);
  });
}

async function holds(
  service: ConversationHoldService,
  places: SessionConversationPlace[],
): Promise<[string, Date][]> {
  return (await service.holdsOf(places)).map(({ sessionId, from }) => [
    sessionId,
    from,
  ]);
}

function endedAt(minute: number): Date {
  return new Date(at(minute).getTime() + 30_000);
}

describe("ConversationHoldService", () => {
  const opened: TestingModule[] = [];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await Promise.all(opened.splice(0).map((module) => module.close()));
  });

  it("is each session from its start, when none was heard to come from another", async () => {
    const { service, module } = await heardBy([["one", "first", "Stop", 1]]);
    opened.push(module);

    expect(
      await holds(service, [place("two", { startedAt: at(3) }), place("one")]),
    ).toEqual([
      ["one", at(0)],
      ["two", at(3)],
    ]);
  });

  it("is the session that gave the last prompt, and one that came from another conversation only since then, those still to write included", async () => {
    const { service, log, module } = await heardBy([
      ["one", "first", "UserPromptSubmit", 1],
      ["came", "second", "UserPromptSubmit", 3],
      ["came", "second", "Stop", 4],
      ["came", "first", "UserPromptSubmit", 5],
      ["came", "first", "Stop", 6],
    ]);
    opened.push(module);
    const shared = [place("came", { startedAt: at(2) }), place("one")];
    const expected = [
      ["one", at(0)],
      ["one", at(1)],
      ["came", at(5)],
    ];

    expect(await holds(service, shared)).toEqual(expected);
    await written(module, 5);
    log.record(heard(["one", "first", "UserPromptSubmit", 7]));

    expect(await holds(service, shared)).toEqual([...expected, ["one", at(7)]]);
  });

  it("is a session alone in it from its first prompt there, when it came from another conversation", async () => {
    const { service, module } = await heardBy([
      ["came", "second", "UserPromptSubmit", 1],
      ["came", "second", "SessionEnd", 4],
      ["came", "first", "UserPromptSubmit", 5],
      ["came", "first", "UserPromptSubmit", 8],
    ]);
    opened.push(module);
    const alone = [place("came")];
    const expected = [
      ["came", at(5)],
      ["came", at(8)],
    ];

    expect(await holds(service, alone)).toEqual(expected);
    await written(module, 4);
    expect(await holds(service, alone)).toEqual(expected);
  });

  it("is a session from the /clear that began the conversation, even with no prompt heard there", async () => {
    const { service, module } = await heardBy([
      ["cleared", "second", "UserPromptSubmit", 1],
      ["cleared", "second", "SessionEnd", 4, { reason: "clear" }],
      ["cleared", "first", "PreToolUse", 6],
    ]);
    opened.push(module);
    const alone = [place("cleared")];

    expect(await holds(service, alone)).toEqual([["cleared", at(4)]]);
    await written(module, 3);
    expect(await holds(service, alone)).toEqual([["cleared", at(4)]]);
  });

  it("is a session from its first prompt there, when it came with /resume after a /clear", async () => {
    const { service, module } = await heardBy([
      ["came", "second", "UserPromptSubmit", 1],
      ["came", "second", "SessionEnd", 2, { reason: "clear" }],
      ["came", "third", "SessionEnd", 3, { reason: "resume" }],
      ["came", "first", "UserPromptSubmit", 5],
    ]);
    opened.push(module);

    expect(await holds(service, [place("came")])).toEqual([["came", at(5)]]);
  });

  it("falls back to the start only of a session whose events no longer tell where it came from", async () => {
    const { service, module } = await heardBy([
      ["came", "second", "UserPromptSubmit", 1],
      ["came", "first", "UserPromptSubmit", 5],
    ]);
    opened.push(module);

    expect(
      await holds(service, [place("came"), place("one", { startedAt: at(3) })]),
    ).toEqual([
      ["one", at(3)],
      ["came", at(5)],
    ]);
  });

  it("falls back to the start of a session its events tell nothing of in that conversation", async () => {
    const { service, module } = await heardBy([
      ["one", "second", "UserPromptSubmit", 5],
    ]);
    opened.push(module);

    expect(await holds(service, [place("one")])).toEqual([["one", at(0)]]);
  });

  it("mixes no two conversations", async () => {
    const { service, module } = await heardBy([]);
    opened.push(module);

    expect(
      await service.holdsOf([
        place("one"),
        place("two", { conversationId: "second" }),
      ]),
    ).toEqual([
      { sessionId: "one", conversationId: "first", from: at(0), to: null },
      { sessionId: "two", conversationId: "second", from: at(0), to: null },
    ]);
  });

  it.each<{
    ends: string;
    events: Heard[];
    expected: [number, number | null][];
  }>([
    {
      ends: "when its program ends, and starts again at its next prompt",
      events: [
        ["one", "first", "UserPromptSubmit", 1],
        ["one", "first", "PreToolUse", 2],
        ["one", "first", "Stop", 3],
        ["one", "first", "SessionEnd", 5],
        ["one", "first", "ProcessExit", 6],
        ["one", "first", "UserPromptSubmit", 20],
        ["one", "first", "Stop", 21],
      ],
      expected: [
        [0, 5],
        [1, 5],
        [20, null],
      ],
    },
    {
      ends: "at the first end, when it is turned on and off again with no prompt",
      events: [
        ["one", "first", "UserPromptSubmit", 1],
        ["one", "first", "ProcessExit", 5],
        ["one", "first", "ProcessExit", 20],
      ],
      expected: [
        [0, 5],
        [1, 5],
      ],
    },
    {
      ends: "when it goes to another conversation, whatever its subagents still say",
      events: [
        ["one", "first", "UserPromptSubmit", 1],
        ["one", "first", "PreToolUse", 2],
        ["one", "second", "PreToolUse", 5],
        ["one", "second", "UserPromptSubmit", 6],
        ["one", "first", "SubagentStop", 7],
        ["one", "first", "UserPromptSubmit", 20],
      ],
      expected: [
        [0, 5],
        [1, 5],
        [20, null],
      ],
    },
    {
      ends: "never, when it was heard to work there again with no prompt told",
      events: [
        ["one", "first", "UserPromptSubmit", 1],
        ["one", "first", "ProcessExit", 5],
        ["one", "first", "PreToolUse", 8],
        ["one", "first", "Stop", 9],
      ],
      expected: [
        [0, null],
        [1, null],
      ],
    },
    {
      ends: "not at the end told for the time before a prompt given at once",
      events: [
        ["one", "first", "UserPromptSubmit", 1],
        ["one", "first", "ProcessExit", 5],
        ["one", "first", "UserPromptSubmit", 5.1],
      ],
      expected: [
        [0, 5],
        [1, 5],
        [5.1, null],
      ],
    },
  ])("ends $ends", async ({ events, expected }) => {
    const { service, module } = await heardBy(events);
    opened.push(module);
    const told = async () =>
      (await service.holdsOf([place("one")])).map(({ from, to }) => [from, to]);
    const holdTimes = expected.map(([from, to]) => [
      at(from),
      to === null ? null : endedAt(to),
    ]);

    expect(await told()).toEqual(holdTimes);
    await written(module, events.length);
    expect(await told()).toEqual(holdTimes);
  });
});
