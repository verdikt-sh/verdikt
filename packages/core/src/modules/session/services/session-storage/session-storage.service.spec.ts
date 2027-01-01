import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import {
  SESSION_DB,
  type SessionDb,
} from "@repo/core/modules/session/database/session.tables";
import {
  DEFAULT_SESSION_EVENT_LOG_LIMITS,
  SESSION_EVENT_LOG_LIMITS,
} from "@repo/core/modules/session/services/session-event-log/session-event-log.config";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import {
  deviceKindOf,
  pinIn,
  removalsOf,
  removeFrom,
  runStorageUpkeep,
  STORAGE_DAY_MS,
  turnOffTask,
} from "@repo/core/test-utils/device-storage-testing";
import { spoilPreference } from "@repo/core/test-utils/preference-testing";
import { recordSessionEvents } from "@repo/core/test-utils/session-event-testing";
import {
  bootTaskCreation,
  createTaskInRepo,
  firstSessionIdOf,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";

const AT = new Date("2026-11-14T10:00:00.000Z");

const MORE_THAN_ONE_BATCH = 1203;

const TO_LATEST = {
  scope: "default",
  keep: { "session-events": null },
  inherit: [],
} as const;

describe("SessionStorageService", () => {
  let bed: TaskCreationBed;
  let db: SessionDb;

  function record(sessionId: string, count: number): Promise<void> {
    return recordSessionEvents(bed.module, { sessionId, count, at: AT });
  }

  beforeEach(async () => {
    bed = await bootTaskCreation({
      overrides: [
        {
          provide: SESSION_EVENT_LOG_LIMITS,
          useValue: {
            ...DEFAULT_SESSION_EVENT_LOG_LIMITS,
            kept: 2,
            trimEvery: 1,
          },
        },
      ],
    });
    db = bed.module.get<symbol, SessionDb>(SESSION_DB);
    await createTaskInRepo(bed, {
      taskId: TASK,
      root: "/code/platform",
      originUrl: "https://example.invalid/platform.git",
    });
    await db.deleteFrom("session_event").execute();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("lists the events by task, those of a session that is gone apart", async () => {
    await record(firstSessionIdOf(TASK), 2);
    await record("session-gone", 1);

    const listed = await deviceKindOf(bed.module, "session-events").list();

    expect(listed).toHaveLength(2);
    expect(listed).toContainEqual(
      expect.objectContaining({
        taskId: TASK,
        taskTitle: "Fix the login",
        id: `${TASK}:2026-11`,
        name: "2 events of 2026-11",
        writtenAt: AT.getTime(),
      }),
    );
    expect(listed).toContainEqual(
      expect.objectContaining({ taskId: null, name: "1 event of 2026-11" }),
    );
  });

  it("leaves the events of a task that is on, then removes every event of it and no other", async () => {
    await record(firstSessionIdOf(TASK), MORE_THAN_ONE_BATCH);
    await record("session-gone", 1);
    const asked = { kind: "session-events", ids: [`${TASK}:2026-11`] } as const;

    await expect(removeFrom(bed.module, asked)).resolves.toMatchObject({
      count: 0,
    });
    await turnOffTask(bed.module, TASK);
    await removeFrom(bed.module, asked);

    const left = await db
      .selectFrom("session_event")
      .select("session_id")
      .execute();
    expect(left).toEqual([{ session_id: "session-gone" }]);
  });

  function keepFor(kept: 30 | null): Promise<void> {
    return removalsOf(bed.module).change({
      type: "choose",
      scope: "default",
      keep: { "session-events": kept },
      send: {},
    });
  }

  async function heardAgain(n: number): Promise<void> {
    const log = bed.module.get(SessionEventLogService, { strict: false });
    log.record({
      sessionId: firstSessionIdOf(TASK),
      conversationId: null,
      n,
      event: "Stop",
      status: "idle",
      body: {},
      bytes: 2,
      at: bed.clock.now(),
    });
    await vi.waitFor(async () => {
      const rows = await db.selectFrom("session_event").select("n").execute();
      if (!rows.some((row) => row.n === n)) {
        throw new Error("the event is not written yet");
      }
    });
  }

  async function daysKept(): Promise<string[]> {
    const rows = await db
      .selectFrom("session_event")
      .select("created_at")
      .orderBy("id")
      .execute();
    return rows.map((row) => row.created_at.toISOString().slice(0, 10));
  }

  async function pass(count: number): Promise<void> {
    bed.clock.advance(count * STORAGE_DAY_MS);
    await runStorageUpkeep(bed.module);
  }

  describe("back to the latest events", () => {
    beforeEach(async () => {
      bed.clock.set(new Date("2026-11-14T10:00:00.000Z"));
      await keepFor(30);
      for (const day of ["2026-11-10", "2026-11-11", "2026-11-12"]) {
        await db
          .insertInto("session_event")
          .values({
            id: uuidV7(new Date(`${day}T10:00:00.000Z`)),
            session_id: firstSessionIdOf(TASK),
            conversation_id: null,
            n: 1,
            event: "Stop",
            status: "idle",
            payload_json: "{}",
            payload_bytes: 2,
            created_at: new Date(`${day}T10:00:00.000Z`),
            updated_at: new Date(`${day}T10:00:00.000Z`),
          })
          .execute();
      }
    });

    it("shows what goes beyond them, waits 7 days, then keeps only the latest", async () => {
      await expect(
        removalsOf(bed.module).previewRule(TO_LATEST),
      ).resolves.toMatchObject({
        count: 1,
        waits: true,
        items: [{ kind: "session-events", id: `${TASK}:2026-11` }],
      });
      await keepFor(null);
      expect(await removalsOf(bed.module).pending()).toMatchObject([
        { kind: "session-events", count: 1 },
      ]);

      await pass(6);
      await heardAgain(11);
      expect(await daysKept()).toHaveLength(4);

      await pass(1.1);
      expect(await removalsOf(bed.module).pending()).toEqual([]);
      await heardAgain(12);
      await vi.waitFor(async () => {
        expect(await daysKept()).toHaveLength(2);
      });
    });

    it("keeps every event once undone", async () => {
      await keepFor(null);
      const [waiting] = await removalsOf(bed.module).pending();
      await removalsOf(bed.module).undo(waiting?.id ?? "");
      await pass(8);
      await heardAgain(11);

      expect(await removalsOf(bed.module).pending()).toEqual([]);
      expect(await daysKept()).toHaveLength(4);
    });

    it("waits 7 days as well when choices that cannot be read are reset", async () => {
      await spoilPreference(bed.module, "deviceStorage");
      await removalsOf(bed.module).change({ type: "reset", scope: "default" });

      expect(await removalsOf(bed.module).pending()).toMatchObject([
        { kind: "session-events", count: 1 },
      ]);
      await heardAgain(11);
      expect(await daysKept()).toHaveLength(4);
    });

    it("waits for nothing when all of them are among the latest", async () => {
      await db.deleteFrom("session_event").execute();

      await keepFor(null);

      expect(await removalsOf(bed.module).pending()).toEqual([]);
    });

    it("never lets their number take a pinned month", async () => {
      await pinIn(bed.module, {
        kind: "session-events",
        id: `${TASK}:2026-11`,
      });
      await expect(
        removalsOf(bed.module).previewRule(TO_LATEST),
      ).resolves.toMatchObject({
        count: 0,
      });
      await keepFor(null);
      await pass(20);
      await heardAgain(11);
      await heardAgain(12);

      expect(await removalsOf(bed.module).pending()).toEqual([]);
      expect(await daysKept()).toHaveLength(5);
    });
  });

  it("lists each month apart, so the old events of a task leave without its latest", async () => {
    const sessionId = firstSessionIdOf(TASK);
    await recordSessionEvents(bed.module, {
      sessionId,
      count: 2,
      at: new Date("2026-09-30T23:59:59.999Z"),
    });
    await recordSessionEvents(bed.module, {
      sessionId,
      count: 1,
      at: new Date("2026-10-01T00:00:00.000Z"),
    });
    await turnOffTask(bed.module, TASK);

    await removeFrom(bed.module, {
      kind: "session-events",
      ids: [`${TASK}:2026-09`],
    });

    const left = await deviceKindOf(bed.module, "session-events").list();
    expect(left.map(({ id }) => id)).toEqual([`${TASK}:2026-10`]);
  });
});
