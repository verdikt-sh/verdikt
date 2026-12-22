import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { MemberDirectoryRepository } from "@repo/core/modules/server/database/member-directory/member-directory.repository";
import {
  MEMBER_DIRECTORY_REPOSITORY,
  type MemberDirectoryRepositoryPort,
} from "@repo/core/modules/server/database/member-directory/member-directory.repository.port";
import {
  SERVER_DB,
  type ServerDb,
} from "@repo/core/modules/server/database/server.tables";
import { MemberDirectoryAggregate } from "@repo/core/modules/server/domain/member-directory/member-directory.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(SERVER_DB),
    {
      provide: MEMBER_DIRECTORY_REPOSITORY,
      useClass: MemberDirectoryRepository,
    },
  ],
})
class MemberDirectoryFixtureModule {}

const OPENED = new Date("2026-11-20T09:00:00.123Z");
const REFRESHED = new Date("2026-11-21T09:00:00.456Z");
const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";
const CONTOSO = "0193f5a0-7c1e-7a00-8000-000000000002";

describe.runIf(testDatabaseKind() === "sqlite")(
  "MemberDirectoryRepository, on SQLite only: the member_directory table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let directories: MemberDirectoryRepositoryPort;
    let db: ServerDb;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [MemberDirectoryFixtureModule],
      }));
      directories = module.get<symbol, MemberDirectoryRepositoryPort>(
        MEMBER_DIRECTORY_REPOSITORY,
      );
      db = module.get<symbol, ServerDb>(SERVER_DB);
    });

    afterEach(async () => {
      await module.close();
    });

    it("finds no directory for an organisation it never refreshed", async () => {
      await expect(directories.getById(NORTHWIND)).resolves.toBeNull();
      await expect(directories.findAll()).resolves.toEqual([]);
    });

    it("reads back the listed members of each organisation and when they were refreshed", async () => {
      const northwind = MemberDirectoryAggregate.empty(NORTHWIND, OPENED);
      northwind.refreshed(
        [
          { id: "ada", name: "Ada" },
          { id: "alan", name: "Alan" },
        ],
        OPENED,
      );
      const contoso = MemberDirectoryAggregate.empty(CONTOSO, OPENED);
      contoso.refreshed([{ id: "grace", name: "Grace" }], OPENED);
      await directories.save([northwind, contoso]);

      const found = await directories.getById(NORTHWIND);

      expect(found?.members).toEqual([
        { id: "ada", name: "Ada" },
        { id: "alan", name: "Alan" },
      ]);
      expect(found?.updatedAt).toEqual(OPENED);
      expect(
        (await directories.findAll()).map((directory) => directory.orgId),
      ).toEqual([NORTHWIND, CONTOSO]);
    });

    it("keeps the name of a member a refresh no longer lists, and marks them as not listed", async () => {
      const directory = MemberDirectoryAggregate.empty(NORTHWIND, OPENED);
      directory.refreshed(
        [
          { id: "ada", name: "Ada" },
          { id: "alan", name: "Alan" },
        ],
        OPENED,
      );
      await directories.save(directory);
      directory.refreshed([{ id: "alan", name: "Alan Turing" }], REFRESHED);
      await directories.save(directory);

      const found = await directories.getById(NORTHWIND);

      expect(found?.members).toEqual([{ id: "alan", name: "Alan Turing" }]);
      expect(found?.nameOf("ada")).toBe("Ada");
      expect(found?.updatedAt).toEqual(REFRESHED);
      const rows = await db
        .selectFrom("member_directory")
        .select(["member_id", "listed"])
        .orderBy("member_id")
        .execute();
      expect(rows).toEqual([
        { member_id: "ada", listed: false },
        { member_id: "alan", listed: true },
      ]);
    });

    it("reads back the email it kept of a member, and keeps none of the others", async () => {
      const directory = MemberDirectoryAggregate.empty(NORTHWIND, OPENED);
      directory.refreshed(
        [
          { id: "ada", name: "Ada" },
          { id: "alan", name: "Alan" },
        ],
        OPENED,
      );
      directory.rememberEmail({ id: "ada", email: "ada@northwind.dev" });
      await directories.save(directory);
      directory.refreshed([{ id: "alan", name: "Alan" }], REFRESHED);
      await directories.save(directory);

      const found = await directories.getById(NORTHWIND);

      expect(found?.memberOf("ada")).toEqual({
        name: "Ada",
        email: "ada@northwind.dev",
      });
      expect(found?.memberOf("alan")).toEqual({ name: "Alan", email: null });
    });

    it("deletes the directory of one organisation only", async () => {
      const northwind = MemberDirectoryAggregate.empty(NORTHWIND, OPENED);
      northwind.refreshed([{ id: "ada", name: "Ada" }], OPENED);
      const contoso = MemberDirectoryAggregate.empty(CONTOSO, OPENED);
      contoso.refreshed([{ id: "grace", name: "Grace" }], OPENED);
      await directories.save([northwind, contoso]);

      await expect(directories.delete(northwind)).resolves.toBe(true);
      await expect(directories.delete(northwind)).resolves.toBe(false);
      await expect(directories.getById(NORTHWIND)).resolves.toBeNull();
      await expect(directories.getById(CONTOSO)).resolves.not.toBeNull();
    });

    it("saves nothing for a directory that knows no one", async () => {
      await directories.save(MemberDirectoryAggregate.empty(NORTHWIND, OPENED));

      await expect(directories.getById(NORTHWIND)).resolves.toBeNull();
    });

    it("keeps its rows in a STRICT table that refuses a listed flag other than 0 or 1", async () => {
      const table = await sql<{
        strict: number;
      }>`select strict from pragma_table_list where name = 'member_directory'`.execute(
        db,
      );

      expect(table.rows).toEqual([{ strict: 1 }]);
      await expect(
        sql`insert into member_directory (org_id, member_id, name, listed, refreshed_at) values ('o', 'm', 'n', 2, 'now')`.execute(
          db,
        ),
      ).rejects.toThrow(/CHECK constraint failed/);
    });
  },
);
