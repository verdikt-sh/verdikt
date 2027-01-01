import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import {
  STORAGE_MOVE_DB,
  STORAGE_MOVE_DURABLE_WRITES,
} from "@repo/core/modules/storage-move/database/storage-move.tables";
import { StorageMoveRepository } from "@repo/core/modules/storage-move/database/storage-move/storage-move.repository";
import {
  STORAGE_MOVE_REPOSITORY,
  type StorageMoveRepositoryPort,
} from "@repo/core/modules/storage-move/database/storage-move/storage-move.repository.port";
import { StorageMoveAggregate } from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";
import { ProvenFilesService } from "@repo/core/modules/storage-move/services/proven-files/proven-files.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(STORAGE_MOVE_DB),
    CoreDatabaseModule.provideDurableWrites(STORAGE_MOVE_DURABLE_WRITES),
    { provide: STORAGE_MOVE_REPOSITORY, useClass: StorageMoveRepository },
    ProvenFilesService,
  ],
})
class StorageMoveFixtureModule {}

const AT = new Date("2026-12-01T10:00:00.000Z");

const LATER = new Date("2026-12-09T10:00:00.000Z");

function followed(id: string, orgId = "northwind"): StorageMoveAggregate {
  return StorageMoveAggregate.follow({
    id,
    item: {
      kind: "conversations",
      itemId: `session-${id}`,
      orgId,
      taskId: "task",
      name: "Fix the login",
      bytes: 12,
    },
    at: AT,
  });
}

function moved(id: string): StorageMoveAggregate {
  const move = followed(id);
  move.proved({
    proof: {
      copyId: "copy",
      contents: "contents",
      bytes: 12,
      files: 1,
      isMasked: true,
    },
    rolledBackAt: AT,
    at: AT,
  });
  move.leave(LATER);
  move.left("removed", LATER);
  move.told("copy", LATER);
  return move;
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "StorageMoveRepository, on SQLite only: the storage_move table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let moves: StorageMoveRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [StorageMoveFixtureModule],
      }));
      moves = module.get<symbol, StorageMoveRepositoryPort>(
        STORAGE_MOVE_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back each move as it was kept, by its id and by its item", async () => {
      const kept = [followed("a"), moved("b")];
      await moves.save(kept);

      await expect(moves.findAll()).resolves.toEqual(kept);
      await expect(moves.getById("b")).resolves.toEqual(kept[1]);
      await expect(
        moves.getByItem({ kind: "conversations", itemId: "session-a" }),
      ).resolves.toEqual(kept[0]);
      await expect(
        moves.getByItem({ kind: "archived-documents", itemId: "session-a" }),
      ).resolves.toBeNull();
    });

    it("keeps what was proven of each file with its move, until the move is deleted", async () => {
      const proven = module.get(ProvenFilesService);
      const move = followed("a");
      const files = [
        {
          path: null,
          bytes: 12,
          hash: "as here",
          sentHash: "as sent",
          isDatabase: false,
          source: { size: 12, mtimeMs: 1.5 },
        },
      ];
      await moves.save(move);
      await proven.keep("a", files);
      move.describe({ name: "Renamed", bytes: 13 });
      await moves.saveDurably(move);

      await expect(moves.getById("a")).resolves.toEqual(move);
      await expect(proven.of("a")).resolves.toEqual(files);
      await moves.delete(move);
      await expect(proven.of("a")).resolves.toBeNull();
    });

    it("forgets the moves of an organisation that is left, and no other", async () => {
      await moves.save([followed("a"), followed("b", "contoso")]);

      await moves.deleteOfOrganisation("northwind");

      expect((await moves.findAll()).map(({ id }) => id)).toEqual(["b"]);
    });
  },
);
