import type { ProcessSnapshot } from "@repo/core/modules/process/process.service";
import { testDatabaseKind } from "@repo/core/test-utils/database-under-test";
import {
  bootLoad,
  LOAD_APP_ROOT,
  type LoadBed,
} from "@repo/core/test-utils/load-testing";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const START = 1000;
const SAMPLE_MS = 10_000;
const NS_PER_MS = 1_000_000;
const MIB = 1024 * 1024;
const DAY_MS = 86_400_000;
const FLUSH_MS = 60_000;

const SNAPSHOT: ProcessSnapshot = {
  rows: [
    {
      pid: LOAD_APP_ROOT,
      ppid: 1,
      pgid: LOAD_APP_ROOT,
      startedAtSeconds: START,
      isZombie: false,
    },
  ],
  owned: [],
};

function figures(cpuMedian: number, cpuPeak: number) {
  return {
    subject: "app",
    subject_id: "",
    part: "all",
    cpu_median: cpuMedian,
    cpu_peak: cpuPeak,
    memory_median: 10 * MIB,
    memory_peak: 20 * MIB,
  };
}

function aMinutePasses(): Promise<unknown> {
  return vi.advanceTimersByTimeAsync(FLUSH_MS);
}

describe.runIf(testDatabaseKind() === "sqlite")("LoadHistoryService", () => {
  let bed: LoadBed;
  let cpuNs = 0;

  async function tick(shareOfOneCore: number): Promise<void> {
    cpuNs += shareOfOneCore * SAMPLE_MS * NS_PER_MS;
    bed.usage.set({ pid: LOAD_APP_ROOT, cpuNs, memoryBytes: 64 * MIB });
    bed.clock.advance(SAMPLE_MS);
    await bed.sampler.tick();
  }

  function minutes() {
    return bed.db
      .selectFrom("load_minute")
      .select([
        "minute",
        "subject",
        "part",
        "samples",
        "cpu_median",
        "cpu_peak",
        "memory_median",
      ])
      .orderBy("minute")
      .execute();
  }

  async function samplesWritten(): Promise<number[]> {
    return (await minutes()).map((row) => row.samples);
  }

  async function samplesAMinuteLater(): Promise<number[]> {
    await aMinutePasses();
    return samplesWritten();
  }

  beforeEach(async () => {
    cpuNs = 0;
    bed = await bootLoad();
    bed.clock.set(new Date("2026-05-04T09:00:00.000Z"));
    bed.snapshots.current = SNAPSHOT;
    bed.usage.set({ pid: LOAD_APP_ROOT, cpuNs, memoryBytes: 64 * MIB });
    await bed.sampler.tick();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("writes the minute so far, then rewrites it with the samples that came since", async () => {
    await tick(0.1);
    await tick(0.3);
    await bed.history.flush();
    const first = await minutes();
    await tick(0.2);
    await bed.history.flush();

    expect(first).toEqual([
      {
        minute: new Date("2026-05-04T09:00:00.000Z"),
        subject: "app",
        part: "all",
        samples: 2,
        cpu_median: 20,
        cpu_peak: 30,
        memory_median: 64 * MIB,
      },
    ]);
    expect(await minutes()).toEqual([
      { ...first[0], samples: 3, cpu_median: 20, cpu_peak: 30 },
    ]);
  });

  it("forgets a finished minute once written, and keeps writing the new one", async () => {
    for (let at = 0; at < 6; at += 1) {
      await tick(0.5);
    }
    await bed.history.flush();

    expect(
      bed.sampler
        .drain("2026-05-04T09:01:00.000Z")
        .has("2026-05-04T09:00:00.000Z"),
    ).toBe(false);
    expect(
      (await minutes()).map((row) => [row.minute.toISOString(), row.samples]),
    ).toEqual([
      ["2026-05-04T09:00:00.000Z", 5],
      ["2026-05-04T09:01:00.000Z", 1],
    ]);
  });

  it("rolls the finished hour up into one row per group when a new hour starts", async () => {
    await bed.history.flush();
    await bed.db
      .insertInto("load_minute")
      .values([
        {
          minute: new Date("2026-05-04T09:10:00.000Z"),
          samples: 6,
          ...figures(10, 40),
        },
        {
          minute: new Date("2026-05-04T09:20:00.000Z"),
          samples: 6,
          ...figures(40, 90),
        },
        {
          minute: new Date("2026-05-04T09:30:00.000Z"),
          samples: 6,
          ...figures(20, 30),
        },
      ])
      .execute();
    bed.clock.set(new Date("2026-05-04T10:00:30.000Z"));

    await bed.history.flush();

    expect(await bed.db.selectFrom("load_hour").selectAll().execute()).toEqual([
      {
        hour: new Date("2026-05-04T09:00:00.000Z"),
        subject: "app",
        subject_id: "",
        part: "all",
        minutes: 3,
        cpu_median: 20,
        cpu_peak: 90,
        memory_median: 10 * MIB,
        memory_peak: 20 * MIB,
      },
    ]);
  });

  it("deletes minutes older than seven days, once rolled up, and hours and annotations older than ninety", async () => {
    const now = new Date("2026-05-04T09:00:00.000Z").getTime();
    const ago = (days: number) => new Date(now - days * DAY_MS - 60_000);
    await bed.db
      .insertInto("load_minute")
      .values([
        { minute: ago(7), samples: 1, ...figures(1, 1) },
        { minute: ago(6), samples: 1, ...figures(1, 1) },
      ])
      .execute();
    await bed.db
      .insertInto("load_hour")
      .values([
        { hour: ago(90), minutes: 1, ...figures(1, 1) },
        { hour: ago(89), minutes: 1, ...figures(1, 1) },
      ])
      .execute();
    await bed.db
      .insertInto("load_annotation")
      .values([
        { id: "old", at: ago(90), task_id: null, kind: "boot", value: "" },
        { id: "kept", at: ago(89), task_id: null, kind: "boot", value: "" },
      ])
      .execute();

    await bed.history.flush();

    expect((await minutes()).map((row) => row.minute)).toEqual([ago(6)]);
    expect(
      await bed.db
        .selectFrom("load_hour")
        .select("hour")
        .orderBy("hour")
        .execute(),
    ).toEqual([
      { hour: ago(89) },
      { hour: new Date("2026-04-27T08:00:00.000Z") },
      { hour: new Date("2026-04-28T08:00:00.000Z") },
    ]);
    expect(
      await bed.db.selectFrom("load_annotation").select("id").execute(),
    ).toEqual([{ id: "kept" }]);
  });

  it.each([
    { days: null, unsent: null, left: ["400 days", "60 days", "20 days"] },
    { days: 30, unsent: null, left: ["20 days"] },
    { days: 30, unsent: 10, left: ["20 days"] },
    { days: 30, unsent: 60, left: ["60 days", "20 days"] },
    { days: 30, unsent: 500, left: ["60 days", "20 days"] },
  ])(
    "keeps the hours and annotations the storage rules keep, $days days, and for a year those not sent yet, from $unsent days ago",
    async ({ days, unsent, left }) => {
      const now = new Date("2026-05-04T09:00:00.000Z").getTime();
      bed.storage.days = days;
      bed.storage.unsentFrom =
        unsent === null ? null : new Date(now - unsent * DAY_MS);
      await bed.db
        .insertInto("load_annotation")
        .values(
          [400, 60, 20].map((age) => ({
            id: `${age} days`,
            at: new Date(now - age * DAY_MS),
            task_id: null,
            kind: "boot" as const,
            value: "",
          })),
        )
        .execute();
      await bed.db
        .insertInto("load_hour")
        .values(
          [400, 60, 20].map((age) => ({
            hour: new Date(now - age * DAY_MS),
            minutes: 1,
            ...figures(1, 1),
          })),
        )
        .execute();

      await bed.history.flush();

      await expect(
        bed.db
          .selectFrom("load_annotation")
          .select("id")
          .orderBy("at")
          .execute(),
      ).resolves.toEqual(left.map((id) => ({ id })));
      await expect(
        bed.db.selectFrom("load_hour").select("hour").execute(),
      ).resolves.toHaveLength(left.length);
    },
  );

  it("refreshes what it knows of tasks and sessions at each flush", async () => {
    await bed.history.flush();
    await bed.history.flush();

    expect(bed.context.refreshes).toBe(2);
  });

  it("writes what it still holds when the app quits", async () => {
    await tick(0.4);

    await bed.history.beforeApplicationShutdown();

    expect((await minutes()).map((row) => row.samples)).toEqual([1]);
    expect(bed.sampler.drain().size).toBe(0);
  });

  it("stops the sampler and writes the tick under way when the app quits", async () => {
    await tick(0.4);
    const release = bed.snapshots.hold();
    const under = tick(0.2);

    const quitting = bed.history.beforeApplicationShutdown();
    release();
    await Promise.all([under, quitting]);
    await tick(0.6);

    expect((await minutes()).map((row) => row.samples)).toEqual([2]);
    expect(bed.sampler.drain().size).toBe(0);
  });

  it("keeps the minutes it could not write, and writes them at the next flush", async () => {
    await tick(0.1);
    await tick(0.3);
    await sql`create trigger refuse_minute before insert on load_minute begin select raise(abort, 'disk I/O error'); end`.execute(
      bed.db,
    );
    bed.clock.set(new Date("2026-05-04T09:01:05.000Z"));

    await expect(bed.history.flush()).rejects.toThrow("disk I/O error");
    await sql`drop trigger refuse_minute`.execute(bed.db);
    await bed.history.flush();

    expect(await minutes()).toEqual([
      {
        minute: new Date("2026-05-04T09:00:00.000Z"),
        subject: "app",
        part: "all",
        samples: 2,
        cpu_median: 20,
        cpu_peak: 30,
        memory_median: 64 * MIB,
      },
    ]);
  });

  it("adds its samples to a minute written before, as by the app before it restarted, instead of replacing it", async () => {
    await bed.db
      .insertInto("load_minute")
      .values({
        minute: new Date("2026-05-04T09:00:00.000Z"),
        samples: 3,
        ...figures(40, 80),
      })
      .execute();
    await tick(0.1);
    await tick(0.3);

    await bed.history.flush();
    await tick(0.2);
    await bed.history.flush();

    expect(
      await bed.db.selectFrom("load_minute").selectAll().execute(),
    ).toEqual([
      {
        minute: new Date("2026-05-04T09:00:00.000Z"),
        subject: "app",
        subject_id: "",
        part: "all",
        samples: 6,
        cpu_median: 30,
        cpu_peak: 80,
        memory_median: 37 * MIB,
        memory_peak: 64 * MIB,
      },
    ]);
  });

  it("counts each sample once and takes the median of all of them, however many times the minute was written", async () => {
    for (const share of [0.1, 0.5, 0.2]) {
      await tick(share);
      await bed.history.flush();
      await bed.history.flush();
    }
    await tick(0.4);
    bed.clock.set(new Date("2026-05-04T09:01:05.000Z"));
    await bed.history.flush();
    await bed.history.flush();

    expect(await minutes()).toEqual([
      {
        minute: new Date("2026-05-04T09:00:00.000Z"),
        subject: "app",
        part: "all",
        samples: 4,
        cpu_median: 30,
        cpu_peak: 50,
        memory_median: 64 * MIB,
      },
    ]);
  });

  it("rolls up a sample whose tick began in the hour before and ended after the flush that closed it", async () => {
    await tick(0.1);
    bed.clock.set(new Date("2026-05-04T09:59:40.000Z"));
    await bed.sampler.tick();
    bed.clock.set(new Date("2026-05-04T09:59:50.000Z"));
    const release = bed.usage.hold();
    const reads = bed.usage.reads.length;
    const late = bed.sampler.tick();
    await expect.poll(() => bed.usage.reads.length).toBe(reads + 1);
    bed.clock.set(new Date("2026-05-04T10:00:05.000Z"));

    const flushing = bed.history.flush();
    release();
    await Promise.all([late, flushing]);
    bed.clock.set(new Date("2026-05-04T11:00:05.000Z"));
    await bed.history.flush();

    expect(
      await bed.db
        .selectFrom("load_hour")
        .select(["hour", "minutes"])
        .orderBy("hour")
        .execute(),
    ).toEqual([{ hour: new Date("2026-05-04T09:00:00.000Z"), minutes: 2 }]);
  });

  it("rolls up a minute it could not write at the end of its hour once it writes it", async () => {
    await tick(0.1);
    await sql`create trigger refuse_minute before insert on load_minute begin select raise(abort, 'disk I/O error'); end`.execute(
      bed.db,
    );
    bed.clock.set(new Date("2026-05-04T10:00:05.000Z"));

    await expect(bed.history.flush()).rejects.toThrow("disk I/O error");
    await sql`drop trigger refuse_minute`.execute(bed.db);
    bed.clock.set(new Date("2026-05-04T10:01:05.000Z"));
    await bed.history.flush();

    expect(
      await bed.db
        .selectFrom("load_hour")
        .select(["hour", "minutes"])
        .execute(),
    ).toEqual([{ hour: new Date("2026-05-04T09:00:00.000Z"), minutes: 1 }]);
  });

  it("goes on rolling up the hours once a clock set a day ahead is set right", async () => {
    await tick(0.1);
    bed.clock.set(new Date("2026-05-05T09:00:00.000Z"));
    await tick(0.1);
    await tick(0.1);
    await bed.history.flush();
    bed.clock.set(new Date("2026-05-05T10:00:05.000Z"));
    await bed.history.flush();

    bed.clock.set(new Date("2026-05-04T09:10:00.000Z"));
    await tick(0.2);
    await tick(0.2);
    await bed.history.flush();
    bed.clock.set(new Date("2026-05-04T10:00:05.000Z"));
    await tick(0.2);
    await tick(0.2);
    await bed.history.flush();
    bed.clock.set(new Date("2026-05-04T11:00:05.000Z"));
    await bed.history.flush();

    expect(
      await bed.db
        .selectFrom("load_hour")
        .select(["hour", "minutes"])
        .orderBy("hour")
        .execute(),
    ).toEqual([
      { hour: new Date("2026-05-04T09:00:00.000Z"), minutes: 1 },
      { hour: new Date("2026-05-04T10:00:00.000Z"), minutes: 1 },
      { hour: new Date("2026-05-05T09:00:00.000Z"), minutes: 1 },
    ]);
  });

  it("adds a sample that comes after its minute was written and forgotten", async () => {
    await tick(0.1);
    await tick(0.3);
    bed.clock.set(new Date("2026-05-04T09:01:00.000Z"));
    await bed.history.flush();
    bed.clock.set(new Date("2026-05-04T09:00:20.000Z"));
    await tick(0.5);
    bed.clock.set(new Date("2026-05-04T09:01:05.000Z"));

    await bed.history.flush();

    expect(await minutes()).toEqual([
      {
        minute: new Date("2026-05-04T09:00:00.000Z"),
        subject: "app",
        part: "all",
        samples: 3,
        cpu_median: 30,
        cpu_peak: 50,
        memory_median: 64 * MIB,
      },
    ]);
  });

  describe("while the app runs", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      bed.history.onApplicationBootstrap();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("writes what it holds every minute", async () => {
      await tick(0.1);
      await aMinutePasses();
      await expect.poll(samplesWritten).toEqual([1]);
      await tick(0.2);

      await expect.poll(samplesAMinuteLater).toEqual([2]);
    });

    it("starts no write while one is under way, and writes again at the next minute", async () => {
      const release = bed.usage.hold();
      const under = tick(0.1);
      await aMinutePasses();
      await aMinutePasses();

      expect(bed.context.refreshes).toBe(1);

      release();
      await under;
      await expect.poll(samplesWritten).toEqual([1]);
      await tick(0.2);
      await expect.poll(samplesAMinuteLater).toEqual([2]);
    });

    it("logs a write the table refused, and writes at the next minute", async () => {
      await tick(0.1);
      await sql`create trigger refuse_minute before insert on load_minute begin select raise(abort, 'disk I/O error'); end`.execute(
        bed.db,
      );
      await aMinutePasses();
      await expect
        .poll(() => bed.logger.messages("warn"))
        .toEqual(["the load history could not be written"]);
      await sql`drop trigger refuse_minute`.execute(bed.db);

      await expect.poll(samplesAMinuteLater).toEqual([1]);
    });

    it("waits for the write under way when the app quits, and starts no other", async () => {
      const release = bed.usage.hold();
      const under = tick(0.1);
      await aMinutePasses();
      const quitting = bed.history.beforeApplicationShutdown();
      release();
      await Promise.all([under, quitting]);

      expect(await samplesWritten()).toEqual([1]);
      await aMinutePasses();
      expect(bed.context.refreshes).toBe(1);
    });
  });
});
