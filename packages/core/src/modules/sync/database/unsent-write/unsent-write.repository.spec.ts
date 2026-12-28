import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { SYNC_DB } from "@repo/core/modules/sync/database/sync.tables";
import { UnsentWriteRepository } from "@repo/core/modules/sync/database/unsent-write/unsent-write.repository";
import {
  UNSENT_WRITE_REPOSITORY,
  type UnsentWriteRepositoryPort,
} from "@repo/core/modules/sync/database/unsent-write/unsent-write.repository.port";
import {
  type TriedWrite,
  UnsentWriteAggregate,
} from "@repo/core/modules/sync/domain/unsent-write/unsent-write.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(SYNC_DB),
    { provide: UNSENT_WRITE_REPOSITORY, useClass: UnsentWriteRepository },
  ],
})
class UnsentWriteFixtureModule {}

const AT = new Date("2026-11-14T10:00:00.123Z");
const NORTHWIND = { orgId: "org-1", owner: "alex" };

function failed(changes: Partial<TriedWrite> = {}): UnsentWriteAggregate {
  return UnsentWriteAggregate.fail(
    {
      ...NORTHWIND,
      name: "comment.save",
      rowId: "row-1",
      revision: 1,
      rowUpdatedAt: AT,
      ...changes,
    },
    { reason: "timeout", at: AT, random: 0.5, shownBefore: false },
  );
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "UnsentWriteRepository, on SQLite only: the sync_unsent_write table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let unsent: UnsentWriteRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [UnsentWriteFixtureModule],
      }));
      unsent = module.get<symbol, UnsentWriteRepositoryPort>(
        UNSENT_WRITE_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("keeps one record per write, the last one saved", async () => {
      const first = failed();
      await unsent.save(first);
      first.failedAgain({ reason: "server-error", at: AT, random: 0.5 });
      await unsent.save(first);

      const kept = await unsent.findAll();

      expect(kept).toEqual([first]);
      await expect(unsent.getById(first.id)).resolves.toEqual(first);
    });

    it("tells apart the members, the organisations and the kinds of write", async () => {
      const mine = failed();
      const task = failed({ name: "task.save" });
      const theirs = failed({ rowId: "row-2", owner: "sam" });
      const elsewhere = failed({ orgId: "org-2" });
      await unsent.save([mine, task, theirs, elsewhere]);

      const ofMine = await unsent.findOf(NORTHWIND);
      const named = await unsent.findOfName(NORTHWIND, "comment.save");

      expect(ofMine.map(({ id }) => id).toSorted()).toEqual(
        [mine.id, task.id].toSorted(),
      );
      expect(named.map(({ id }) => id)).toEqual([mine.id]);
    });

    it("finds and forgets several writes at once, the overtaken one beside its row apart", async () => {
      const first = failed();
      const second = failed({ rowId: "row-2" });
      const overtaken = first.overtakenBy(AT, {
        id: "row-1",
        updatedAt: AT.toISOString(),
      });
      await unsent.save([first, second, overtaken]);

      const found = await unsent.findRows(NORTHWIND, {
        name: "comment.save",
        ids: ["row-1", "row-2", "row-3"],
      });
      await unsent.deleteAll(found);

      expect(found.map(({ id }) => id).toSorted()).toEqual(
        [first.id, second.id].toSorted(),
      );
      await expect(unsent.findAll()).resolves.toEqual([overtaken]);
      await expect(unsent.getById(overtaken.id)).resolves.toEqual(overtaken);
    });

    it("forgets one write, or all those of an organisation", async () => {
      const elsewhere = failed({ orgId: "org-2" });
      const other = failed({ rowId: "row-2" });
      await unsent.save([failed(), other, elsewhere]);

      await expect(unsent.delete(other)).resolves.toBe(true);
      await expect(unsent.delete(other)).resolves.toBe(false);
      await unsent.forget("org-1");

      const left = await unsent.findAll();
      expect(left.map(({ id }) => id)).toEqual([elsewhere.id]);
    });
  },
);
