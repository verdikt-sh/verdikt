import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { SkillUseUploadRepository } from "@repo/core/modules/skill-use/database/skill-use-upload/skill-use-upload.repository";
import {
  SKILL_USE_UPLOAD_REPOSITORY,
  type SkillUseUploadRepositoryPort,
} from "@repo/core/modules/skill-use/database/skill-use-upload/skill-use-upload.repository.port";
import { SKILL_USE_DB } from "@repo/core/modules/skill-use/database/skill-use.tables";
import { SkillUseUploadAggregate } from "@repo/core/modules/skill-use/domain/skill-use-upload/skill-use-upload.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(SKILL_USE_DB),
    {
      provide: SKILL_USE_UPLOAD_REPOSITORY,
      useClass: SkillUseUploadRepository,
    },
  ],
})
class SkillUseUploadFixtureModule {}

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const OTHER_ORG = "0193f5a0-7c1e-7a00-8000-000000000002";
const AT = new Date("2026-12-01T10:00:00.000Z");
const LATER = new Date("2026-12-01T11:00:00.000Z");

describe.runIf(testDatabaseKind() === "sqlite")(
  "SkillUseUploadRepository, on SQLite only: the skill_use_upload table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let uploads: SkillUseUploadRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [SkillUseUploadFixtureModule],
      }));
      uploads = module.get<symbol, SkillUseUploadRepositoryPort>(
        SKILL_USE_UPLOAD_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back the upload of an organisation as it was kept, and nothing for another one", async () => {
      await uploads.save(SkillUseUploadAggregate.start({ orgId: ORG, at: AT }));

      expect(await uploads.getById(ORG)).toEqual(
        SkillUseUploadAggregate.start({ orgId: ORG, at: AT }),
      );
      expect(await uploads.getById(OTHER_ORG)).toBeNull();
    });

    it("keeps one row per organisation, moved forward when saved again", async () => {
      const upload = SkillUseUploadAggregate.start({ orgId: ORG, at: AT });
      await uploads.save(upload);

      upload.advance(52, LATER);
      await uploads.save(upload);

      const found = await uploads.getById(ORG);
      expect({
        offset: found?.offset,
        createdAt: found?.createdAt,
        updatedAt: found?.updatedAt,
      }).toEqual({ offset: 52, createdAt: AT, updatedAt: LATER });
      expect(await uploads.findAll()).toHaveLength(1);
    });

    it("saves several uploads at once, and nothing from an empty list", async () => {
      await uploads.save([]);
      await uploads.save([
        SkillUseUploadAggregate.start({ orgId: ORG, at: AT }),
        SkillUseUploadAggregate.start({ orgId: OTHER_ORG, at: AT }),
      ]);

      expect(await uploads.findAll()).toHaveLength(2);
    });

    it("forgets a deleted upload", async () => {
      const upload = SkillUseUploadAggregate.start({ orgId: ORG, at: AT });
      await uploads.save(upload);

      await expect(uploads.delete(upload)).resolves.toBe(true);
      await expect(uploads.getById(ORG)).resolves.toBeNull();
    });
  },
);
