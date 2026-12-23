import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import {
  ROLL_UP_REPOSITORY,
  type RollUpRepositoryPort,
} from "@repo/core/modules/load/database/roll-up/roll-up.repository.port";
import { RollUpAggregate } from "@repo/core/modules/load/domain/roll-up/roll-up.aggregate";
import { loadRepositories } from "@repo/core/modules/load/load.module";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({ providers: loadRepositories() })
class RollUpFixtureModule {}

const NINE = new Date("2026-12-07T09:00:00.000Z");
const TEN = new Date("2026-12-07T10:00:00.000Z");
const ELEVEN = new Date("2026-12-07T11:00:00.000Z");

function rollUp(hour: Date, subjectId: string): RollUpAggregate {
  return rollUpOf({ hour, subjectId, minutes: 60 });
}

function rollUpOf({
  hour,
  subjectId,
  minutes,
}: {
  hour: Date;
  subjectId: string;
  minutes: number;
}): RollUpAggregate {
  return RollUpAggregate.make({
    hour,
    group: { subject: "task", subjectId, part: "all" },
    figures: {
      minutes,
      cpuMedian: 1.5,
      cpuPeak: 3,
      memoryMedian: 100,
      memoryPeak: 200,
    },
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "RollUpRepository, on SQLite only: the load history lives in the host's database alone",
  () => {
    let module: TestingModule;
    let rollUps: RollUpRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [RollUpFixtureModule],
      }));
      rollUps = module.get<symbol, RollUpRepositoryPort>(ROLL_UP_REPOSITORY);
    });

    afterEach(async () => {
      await module.close();
    });

    it("keeps one roll-up per hour and group, replaced when saved again", async () => {
      await rollUps.save([
        rollUpOf({ hour: TEN, subjectId: "a", minutes: 10 }),
        rollUp(NINE, "a"),
      ]);
      await rollUps.save(rollUpOf({ hour: TEN, subjectId: "a", minutes: 20 }));

      expect(await rollUps.findAll()).toEqual([
        rollUp(NINE, "a"),
        rollUpOf({ hour: TEN, subjectId: "a", minutes: 20 }),
      ]);
      expect(await rollUps.findLatestBefore(ELEVEN)).toEqual(
        rollUpOf({ hour: TEN, subjectId: "a", minutes: 20 }),
      );
      expect(await rollUps.findLatestBefore(TEN)).toEqual(rollUp(NINE, "a"));
      expect(await rollUps.findLatestBefore(NINE)).toBeNull();
      expect(await rollUps.getById(rollUp(NINE, "a").id)).toEqual(
        rollUp(NINE, "a"),
      );
    });

    it("finds the roll-ups after a position, in upload order, before an hour", async () => {
      await rollUps.save([
        rollUp(NINE, "a"),
        rollUp(TEN, "a"),
        rollUp(TEN, "b"),
        rollUp(TEN, "c"),
        rollUp(ELEVEN, "a"),
      ]);

      const after = (group: string | null) =>
        rollUps.findAfter({
          after: {
            hour: TEN,
            group:
              group === null
                ? null
                : { subject: "task", subjectId: group, part: "all" },
          },
          before: ELEVEN,
          limit: null,
        });

      expect(await after("a")).toEqual([rollUp(TEN, "b"), rollUp(TEN, "c")]);
      expect(await after(null)).toEqual([]);
      expect(
        await rollUps.findAfter({
          after: { hour: NINE, group: null },
          before: ELEVEN,
          limit: 1,
        }),
      ).toEqual([rollUp(TEN, "a")]);
    });

    it("trims the roll-ups before a time", async () => {
      await rollUps.save([rollUp(NINE, "a"), rollUp(TEN, "a")]);

      await rollUps.deleteBefore(TEN);

      expect(await rollUps.findAll()).toEqual([rollUp(TEN, "a")]);
      expect(await rollUps.delete(rollUp(TEN, "a"))).toBe(true);
      expect(await rollUps.findAll()).toEqual([]);
    });
  },
);
