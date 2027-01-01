import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { DEVICE_STORAGE_DB } from "@repo/core/modules/device-storage/database/device-storage.tables";
import { PendingRemovalRepository } from "@repo/core/modules/device-storage/database/pending-removal/pending-removal.repository";
import {
  PENDING_REMOVAL_REPOSITORY,
  type PendingRemovalRepositoryPort,
} from "@repo/core/modules/device-storage/database/pending-removal/pending-removal.repository.port";
import {
  PendingRemovalAggregate,
  type Restores,
} from "@repo/core/modules/device-storage/domain/pending-removal/pending-removal.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { storedItem } from "@repo/core/test-utils/device-storage-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(DEVICE_STORAGE_DB),
    { provide: PENDING_REMOVAL_REPOSITORY, useClass: PendingRemovalRepository },
  ],
})
class PendingRemovalFixtureModule {}

const AT = new Date("2026-12-01T10:00:00.000Z");
const LATER = new Date("2026-12-02T10:00:00.000Z");

interface RemovalGiven {
  restores?: Restores;
  at?: Date;
}

function removal(
  id: string,
  { restores = { type: "inherit" }, at = AT }: RemovalGiven = {},
): PendingRemovalAggregate {
  return PendingRemovalAggregate.propose({
    id,
    kind: "run-code",
    scope: "default",
    items: ["a", "b"].map((one) => storedItem({ kind: "run-code", id: one })),
    restores,
    at,
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "PendingRemovalRepository, on SQLite only: the storage_pending_removal table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let kept: PendingRemovalRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [PendingRemovalFixtureModule],
      }));
      kept = module.get<symbol, PendingRemovalRepositoryPort>(
        PENDING_REMOVAL_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back each removal as it was kept, the first to leave first", async () => {
      const removals = [
        removal("late", { restores: { type: "pin" }, at: LATER }),
        removal("early", {
          restores: { type: "choose", keep: { "run-code": null } },
        }),
      ];
      await kept.save(removals);

      await expect(kept.findAll()).resolves.toEqual(removals.toReversed());
      await expect(kept.getById("late")).resolves.toEqual(removals[0]);
    });

    it("replaces a removal asked again, with its new dates", async () => {
      await kept.save(removal("one"));
      const again = removal("one", { at: LATER });
      await kept.save(again);

      await expect(kept.findAll()).resolves.toEqual([again]);
    });

    it("adds what every removal waited, and starts again once asked again", async () => {
      await kept.save([removal("one"), removal("two")]);
      await kept.addWaited(40);
      await kept.addWaited(2);

      const waited = await kept.findAll();
      expect(waited.map(({ waitedMs }) => waitedMs)).toEqual([42, 42]);
      await kept.save(removal("one", { at: LATER }));
      await expect(kept.getById("one")).resolves.toMatchObject({ waitedMs: 0 });
    });

    it("deletes a removal once, and keeps nothing of an empty list", async () => {
      await kept.save([]);
      await kept.save(removal("one"));

      await expect(kept.delete(removal("one"))).resolves.toBe(true);
      await expect(kept.delete(removal("one"))).resolves.toBe(false);
      await expect(kept.findAll()).resolves.toEqual([]);
    });
  },
);
