import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { PortRangeRepository } from "@repo/core/modules/port/database/port-range/port-range.repository";
import {
  PORT_RANGE_REPOSITORY,
  type PortRangeRepositoryPort,
} from "@repo/core/modules/port/database/port-range/port-range.repository.port";
import { PORT_DB } from "@repo/core/modules/port/database/port.tables";
import { PortRangeAggregate } from "@repo/core/modules/port/domain/port-range/port-range.aggregate";
import { PortRangeDomainService } from "@repo/core/modules/port/domain/services/port-range/port-range.domain-service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(PORT_DB),
    PortRangeDomainService,
    { provide: PORT_RANGE_REPOSITORY, useClass: PortRangeRepository },
  ],
})
class PortRangeFixtureModule {}

const AT = new Date("2026-11-15T10:00:00.000Z");

function taskId(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`;
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "PortRangeRepository, on SQLite only: the port_range table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let ranges: PortRangeRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [PortRangeFixtureModule],
      }));
      ranges = module.get<symbol, PortRangeRepositoryPort>(
        PORT_RANGE_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("claims the lowest free base for a task, and the same range again for the same task", async () => {
      const first = await ranges.claim({ taskId: taskId(1), at: AT });
      const second = await ranges.claim({ taskId: taskId(2), at: AT });
      const again = await ranges.claim({ taskId: taskId(1), at: AT });

      expect([first?.base, second?.base, again?.base]).toEqual([
        4300, 4310, 4300,
      ]);
      expect(again?.createdAt).toEqual(AT);
    });

    it("gives fifty ranges claimed at once fifty different bases", async () => {
      const claimed = await Promise.all(
        Array.from({ length: 50 }, (_, index) =>
          ranges.claim({ taskId: taskId(index), at: AT }),
        ),
      );

      const bases = claimed.map((range) => range?.base);
      expect(new Set(bases).size).toBe(50);
      expect(bases.toSorted((a = 0, b = 0) => a - b)).toEqual(
        Array.from({ length: 50 }, (_, index) => 4300 + index * 10),
      );
    });

    it("finds the ranges of a list of tasks, those they have, however long the list is", async () => {
      await ranges.claim({ taskId: taskId(1), at: AT });
      await ranges.claim({ taskId: taskId(2), at: AT });
      await ranges.claim({ taskId: taskId(3), at: AT });

      const found = await ranges.findByIds([
        taskId(3),
        ...Array.from({ length: 40_000 }, (_, index) => taskId(index + 10)),
        taskId(1),
      ]);

      expect(new Map(found.map((range) => [range.taskId, range.base]))).toEqual(
        new Map([
          [taskId(1), 4300],
          [taskId(3), 4320],
        ]),
      );
      await expect(ranges.findByIds([])).resolves.toEqual([]);
    });

    it("fills the lowest hole a deleted range left", async () => {
      await ranges.save([
        PortRangeAggregate.claim({ taskId: taskId(1), base: 4300, at: AT }),
        PortRangeAggregate.claim({ taskId: taskId(2), base: 4320, at: AT }),
      ]);

      const claimed = await ranges.claim({ taskId: taskId(3), at: AT });

      expect(claimed?.base).toBe(4310);
      expect((await ranges.findAll()).map((range) => range.base)).toEqual([
        4300, 4310, 4320,
      ]);
    });

    it("refuses two tasks on one base", async () => {
      await ranges.save(
        PortRangeAggregate.claim({ taskId: taskId(1), base: 4300, at: AT }),
      );

      await expect(
        ranges.save(
          PortRangeAggregate.claim({ taskId: taskId(2), base: 4300, at: AT }),
        ),
      ).rejects.toThrow(/UNIQUE/);
    });

    it("deletes a range", async () => {
      const range = await ranges.claim({ taskId: taskId(1), at: AT });
      if (range === null) throw new Error("no range was claimed");

      expect(await ranges.delete(range)).toBe(true);
      expect(await ranges.getById(taskId(1))).toBeNull();
    });
  },
);
