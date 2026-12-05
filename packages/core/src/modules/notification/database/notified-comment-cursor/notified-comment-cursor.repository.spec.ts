import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { NOTIFICATION_DB } from "@repo/core/modules/notification/database/notification.tables";
import { NotifiedCommentCursorRepository } from "@repo/core/modules/notification/database/notified-comment-cursor/notified-comment-cursor.repository";
import {
  NOTIFIED_COMMENT_CURSOR_REPOSITORY,
  type NotifiedCommentCursorRepositoryPort,
} from "@repo/core/modules/notification/database/notified-comment-cursor/notified-comment-cursor.repository.port";
import { NotifiedCommentCursorAggregate } from "@repo/core/modules/notification/domain/notified-comment-cursor/notified-comment-cursor.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(NOTIFICATION_DB),
    {
      provide: NOTIFIED_COMMENT_CURSOR_REPOSITORY,
      useClass: NotifiedCommentCursorRepository,
    },
  ],
})
class NotifiedCommentCursorFixtureModule {}

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const OTHER_ORG = "0193f5a0-7c1e-7a00-8000-000000000002";
const AT = new Date("2026-12-01T10:00:00.000Z");
const LATER = new Date("2026-12-01T11:00:00.000Z");

describe.runIf(testDatabaseKind() === "sqlite")(
  "NotifiedCommentCursorRepository, on SQLite only: the notified_comment_cursor table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let cursors: NotifiedCommentCursorRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [NotifiedCommentCursorFixtureModule],
      }));
      cursors = module.get<symbol, NotifiedCommentCursorRepositoryPort>(
        NOTIFIED_COMMENT_CURSOR_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back the cursor of an organisation as it was kept, and nothing for another one", async () => {
      await cursors.save(
        NotifiedCommentCursorAggregate.start({ orgId: ORG, seq: 40, at: AT }),
      );

      expect(await cursors.getById(ORG)).toEqual(
        NotifiedCommentCursorAggregate.start({ orgId: ORG, seq: 40, at: AT }),
      );
      expect(await cursors.getById(OTHER_ORG)).toBeNull();
    });

    it("keeps one row per organisation, moved forward when saved again", async () => {
      const cursor = NotifiedCommentCursorAggregate.start({
        orgId: ORG,
        seq: 40,
        at: AT,
      });
      await cursors.save(cursor);

      cursor.advance(52, LATER);
      await cursors.save(cursor);

      const found = await cursors.getById(ORG);
      expect({
        seq: found?.seq,
        createdAt: found?.createdAt,
        updatedAt: found?.updatedAt,
      }).toEqual({ seq: 52, createdAt: AT, updatedAt: LATER });
      expect(await cursors.findAll()).toHaveLength(1);
    });

    it("forgets a deleted cursor", async () => {
      const cursor = NotifiedCommentCursorAggregate.start({
        orgId: ORG,
        seq: 40,
        at: AT,
      });
      await cursors.save(cursor);

      await expect(cursors.delete(cursor)).resolves.toBe(true);
      await expect(cursors.getById(ORG)).resolves.toBeNull();
    });
  },
);
