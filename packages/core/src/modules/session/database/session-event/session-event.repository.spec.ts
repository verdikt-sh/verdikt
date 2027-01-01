import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { SessionEventRepository } from "@repo/core/modules/session/database/session-event/session-event.repository";
import {
  SESSION_EVENT_REPOSITORY,
  type SessionEventRepositoryPort,
} from "@repo/core/modules/session/database/session-event/session-event.repository.port";
import { SESSION_DB } from "@repo/core/modules/session/database/session.tables";
import { SessionEventAggregate } from "@repo/core/modules/session/domain/session-event/session-event.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(SESSION_DB),
    { provide: SESSION_EVENT_REPOSITORY, useClass: SessionEventRepository },
  ],
})
class SessionEventFixtureModule {}

const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const START = Date.parse("2026-11-16T10:00:00.000Z");

function event(index: number): SessionEventAggregate {
  const at = new Date(START + index * 1000);
  return SessionEventAggregate.record({
    id: uuidV7(at),
    sessionId: SESSION,
    conversationId: index === 0 ? null : "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b",
    n: index,
    event: index === 0 ? "ProcessExit" : "PreToolUse",
    status: "working",
    payload: { index, list: [true, null, "two"] },
    payloadBytes: 100 + index,
    at,
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "SessionEventRepository, on SQLite only: the session_event table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let events: SessionEventRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [SessionEventFixtureModule],
      }));
      events = module.get<symbol, SessionEventRepositoryPort>(
        SESSION_EVENT_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("writes a batch at once and gives each event back as it was, oldest first", async () => {
      const batch = [event(0), event(1), event(2)];

      await events.save(batch);

      expect(await events.findAll()).toEqual(batch);
      expect(await events.getById(batch[1]?.id ?? "")).toEqual(batch[1]);
    });

    it("writes nothing for an empty batch", async () => {
      await events.save([]);

      expect(await events.findAll()).toEqual([]);
    });

    it("keeps only the most recent events beyond a limit", async () => {
      const batch = [0, 1, 2, 3, 4].map((index) => event(index));
      await events.save(batch);

      await events.deleteBeyond(2, []);

      expect(await events.findAll()).toEqual(batch.slice(3));
    });

    it("never deletes the events of a pinned month, however many came since", async () => {
      const old = SessionEventAggregate.record({
        id: uuidV7(new Date("2025-10-14T10:00:00.000Z")),
        sessionId: SESSION,
        conversationId: null,
        n: 1,
        event: "Stop",
        status: "idle",
        payload: {},
        payloadBytes: 2,
        at: new Date("2025-10-14T10:00:00.000Z"),
      });
      const batch = [0, 1, 2].map((index) => event(index));
      await events.save([old, ...batch]);

      await events.deleteBeyond(1, ["no-task:2025-10", "no-task:2025-09"]);

      expect(await events.findAll()).toEqual([old, ...batch.slice(2)]);
    });

    it("deletes nothing while the table holds fewer events than the limit", async () => {
      const batch = [event(0), event(1)];
      await events.save(batch);

      await events.deleteBeyond(5, []);

      expect(await events.findAll()).toEqual(batch);
    });

    it("deletes one event, and says when it had none to delete", async () => {
      const [first, second] = [event(0), event(1)];
      await events.save(first);

      expect(await events.delete(first)).toBe(true);
      expect(await events.delete(second)).toBe(false);
      expect(await events.findAll()).toEqual([]);
    });
  },
);
