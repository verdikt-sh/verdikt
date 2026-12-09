import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import {
  LOAD_MINUTE_REPOSITORY,
  type LoadMinuteRepositoryPort,
} from "@repo/core/modules/load/database/load-minute/load-minute.repository.port";
import { LoadMinuteAggregate } from "@repo/core/modules/load/domain/load-minute/load-minute.aggregate";
import { loadRepositories } from "@repo/core/modules/load/load.module";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({ providers: loadRepositories() })
class LoadMinuteFixtureModule {}

const FIRST = new Date("2026-12-07T09:00:00.000Z");
const SECOND = new Date("2026-12-07T09:01:00.000Z");
const THIRD = new Date("2026-12-07T09:02:00.000Z");

function minuteOf(minute: Date, samples = 6): LoadMinuteAggregate {
  return LoadMinuteAggregate.record({
    minute,
    group: { subject: "repo", subjectId: "repo/with/slashes", part: "script" },
    figures: {
      samples,
      cpuMedian: 1.5,
      cpuPeak: 3.25,
      memoryMedian: 10,
      memoryPeak: 20,
    },
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "LoadMinuteRepository, on SQLite only: the load history lives in the host's database alone",
  () => {
    let module: TestingModule;
    let minutes: LoadMinuteRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [LoadMinuteFixtureModule],
      }));
      minutes = module.get<symbol, LoadMinuteRepositoryPort>(
        LOAD_MINUTE_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("keeps one load minute per minute and group, replaced when saved again", async () => {
      await minutes.save([minuteOf(FIRST), minuteOf(SECOND)]);
      await minutes.save(minuteOf(FIRST, 12));

      expect(await minutes.getById(minuteOf(FIRST).id)).toEqual(
        minuteOf(FIRST, 12),
      );
      expect(await minutes.findInMinutes([SECOND])).toEqual([minuteOf(SECOND)]);
      expect(await minutes.findInMinutes([])).toEqual([]);
    });

    it("finds the load minutes of a span, and trims those before a time", async () => {
      await minutes.save([minuteOf(FIRST), minuteOf(SECOND), minuteOf(THIRD)]);

      expect(await minutes.findBetween(SECOND, THIRD)).toEqual([
        minuteOf(SECOND),
      ]);

      await minutes.deleteBefore(SECOND);

      expect(await minutes.findAll()).toEqual([
        minuteOf(SECOND),
        minuteOf(THIRD),
      ]);
      expect(await minutes.delete(minuteOf(SECOND))).toBe(true);
      expect(await minutes.findAll()).toEqual([minuteOf(THIRD)]);
    });
  },
);
