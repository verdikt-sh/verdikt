import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import {
  LOAD_UPLOAD_REPOSITORY,
  type LoadUploadRepositoryPort,
} from "@repo/core/modules/load/database/load-upload/load-upload.repository.port";
import { LoadUploadAggregate } from "@repo/core/modules/load/domain/load-upload/load-upload.aggregate";
import { loadRepositories } from "@repo/core/modules/load/load.module";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({ providers: loadRepositories() })
class LoadUploadFixtureModule {}

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const MEMBER = "0193f5a0-7c1e-7a00-8000-0000000000a1";
const SINCE = new Date("2026-12-07T09:00:00.000Z");
const TEN = new Date("2026-12-07T10:00:00.000Z");
const ELEVEN = new Date("2026-12-07T11:00:00.000Z");
const GROUP = { subject: "task", subjectId: "t-1", part: "script" };

describe.runIf(testDatabaseKind() === "sqlite")(
  "LoadUploadRepository, on SQLite only: the load history lives in the host's database alone",
  () => {
    let module: TestingModule;
    let uploads: LoadUploadRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [LoadUploadFixtureModule],
      }));
      uploads = module.get<symbol, LoadUploadRepositoryPort>(
        LOAD_UPLOAD_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("keeps how far the load went, down to the group inside an hour, one row per membership", async () => {
      const upload = LoadUploadAggregate.start({
        organisationId: ORG,
        memberId: MEMBER,
        since: SINCE,
      });
      upload.sentThrough({ hour: TEN, group: GROUP }, TEN);
      await uploads.save(upload);

      expect((await uploads.getById(upload.id))?.sent).toEqual({
        hour: TEN,
        group: GROUP,
      });

      upload.sentThrough({ hour: ELEVEN, group: null }, ELEVEN);
      await uploads.save(upload);

      const found = await uploads.findAll();
      expect(found.map(({ sent }) => sent)).toEqual([
        { hour: ELEVEN, group: null },
      ]);
      expect(await uploads.getById("not-a-membership")).toBeNull();
      expect(await uploads.delete(upload)).toBe(true);
    });
  },
);
