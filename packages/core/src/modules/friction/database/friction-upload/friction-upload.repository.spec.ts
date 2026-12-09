import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { FrictionUploadRepository } from "@repo/core/modules/friction/database/friction-upload/friction-upload.repository";
import {
  FRICTION_UPLOAD_REPOSITORY,
  type FrictionUploadRepositoryPort,
} from "@repo/core/modules/friction/database/friction-upload/friction-upload.repository.port";
import { FRICTION_DB } from "@repo/core/modules/friction/database/friction.tables";
import { FrictionUploadAggregate } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(FRICTION_DB),
    { provide: FRICTION_UPLOAD_REPOSITORY, useClass: FrictionUploadRepository },
  ],
})
class FrictionUploadFixtureModule {}

const AT = new Date("2026-12-05T10:00:00.000Z");
const LATER = new Date("2026-12-05T10:05:00.000Z");

const MEMBER = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  owner: "0190a3c2-7b1e-7c00-8000-0000000000e1",
};

function idOf(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`;
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "FrictionUploadRepository, on SQLite only: the friction_upload table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let uploads: FrictionUploadRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [FrictionUploadFixtureModule],
      }));
      uploads = module.get<symbol, FrictionUploadRepositoryPort>(
        FRICTION_UPLOAD_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("keeps how far a member's frictions were sent", async () => {
      const upload = FrictionUploadAggregate.start({
        id: idOf(1),
        member: MEMBER,
        at: AT,
      });
      await uploads.save(upload);
      upload.advanceTo(240, LATER);

      await uploads.save(upload);

      expect(await uploads.getById(idOf(1))).toMatchObject({
        id: idOf(1),
        ...MEMBER,
        offset: 240,
        createdAt: AT,
        updatedAt: LATER,
      });
    });

    it("finds the upload of a member, and none for another member", async () => {
      await uploads.save(
        FrictionUploadAggregate.start({ id: idOf(1), member: MEMBER, at: AT }),
      );

      expect((await uploads.findOfMember(MEMBER))?.id).toBe(idOf(1));
      expect(
        await uploads.findOfMember({ ...MEMBER, owner: idOf(9) }),
      ).toBeNull();
    });

    it("refuses a second upload for the same member", async () => {
      await uploads.save(
        FrictionUploadAggregate.start({ id: idOf(1), member: MEMBER, at: AT }),
      );

      await expect(
        uploads.save(
          FrictionUploadAggregate.start({
            id: idOf(2),
            member: MEMBER,
            at: AT,
          }),
        ),
      ).rejects.toThrow(/UNIQUE/u);
    });

    it("lists and deletes the uploads", async () => {
      const first = FrictionUploadAggregate.start({
        id: idOf(1),
        member: MEMBER,
        at: AT,
      });
      await uploads.save([
        first,
        FrictionUploadAggregate.start({
          id: idOf(2),
          member: { ...MEMBER, orgId: idOf(8) },
          at: LATER,
        }),
      ]);

      expect((await uploads.findAll()).map(({ id }) => id)).toEqual([
        idOf(1),
        idOf(2),
      ]);
      expect(await uploads.delete(first)).toBe(true);
      expect((await uploads.findAll()).map(({ id }) => id)).toEqual([idOf(2)]);
    });
  },
);
