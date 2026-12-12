import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import Database from "better-sqlite3";
import { Kysely, SqliteDialect } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";
const CONTOSO = "0193f5a0-7c1e-7a00-8000-000000000002";
const AT = "2026-11-14T10:00:00.000Z";

function migrationsBefore(name: string): typeof sqliteMigrations {
  return Object.fromEntries(
    Object.entries(sqliteMigrations).filter(([key]) => key < name),
  );
}

function organisation(orgId: string, attached: boolean) {
  return {
    org_id: orgId,
    owner: `${orgId.slice(0, -2)}a1`,
    client_id: `client-${orgId}`,
    attached: attached ? 1 : 0,
    stage: "live",
    last_mutation_id: 0,
    cursor: 0,
    created_at: AT,
    updated_at: AT,
  };
}

describe("the SQLite migrations, for several organisations (ADR-0183)", () => {
  let db: Kysely<any>;

  beforeEach(() => {
    db = new Kysely({
      dialect: new SqliteDialect({ database: new Database(":memory:") }),
    });
  });

  afterEach(async () => {
    await db.destroy();
  });

  it("lets two organisations be attached at once", async () => {
    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await db
      .insertInto("sync_organisation")
      .values([organisation(NORTHWIND, true), organisation(CONTOSO, true)])
      .execute();

    await expect(
      db.selectFrom("sync_organisation").select("org_id").execute(),
    ).resolves.toHaveLength(2);
  });

  it("marks no organisation as leaving after the update, and lets one be marked", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0056")).migrateToLatest();
    await db
      .insertInto("sync_organisation")
      .values(organisation(NORTHWIND, true))
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db.selectFrom("sync_organisation").select("leaving_at").execute(),
    ).resolves.toEqual([{ leaving_at: null }]);
    await db.updateTable("sync_organisation").set({ leaving_at: AT }).execute();
    await expect(
      db.selectFrom("sync_organisation").select("leaving_at").execute(),
    ).resolves.toEqual([{ leaving_at: AT }]);
  });

  it("pulls every organisation again from the start, so the documents of every kind an older app was not handed come down (ADR-0191)", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0059")).migrateToLatest();
    await db
      .insertInto("sync_organisation")
      .values([
        { ...organisation(NORTHWIND, true), cursor: 42 },
        { ...organisation(CONTOSO, false), cursor: 7 },
      ])
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db.selectFrom("sync_organisation").select("cursor").execute(),
    ).resolves.toEqual([{ cursor: 0 }, { cursor: 0 }]);
  });

  it("takes the current organisation from the organisation attached before the update", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0048")).migrateToLatest();
    await db
      .insertInto("sync_organisation")
      .values([organisation(CONTOSO, false), organisation(NORTHWIND, true)])
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db
        .selectFrom("preference")
        .select("value")
        .where("name", "=", "currentOrganisation")
        .executeTakeFirst(),
    ).resolves.toEqual({
      value: JSON.stringify({ v: 1, value: NORTHWIND }),
    });
  });

  it("keeps the write identity of the attached organisation under its organisation", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0048")).migrateToLatest();
    const identity = { orgId: NORTHWIND, owner: CONTOSO };
    await db
      .insertInto("preference")
      .values({
        name: "organisationIdentity",
        value: JSON.stringify({ v: 1, value: identity }),
        created_at: AT,
        updated_at: AT,
      })
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    const row = await db
      .selectFrom("preference")
      .select("value")
      .where("name", "=", "organisationIdentities")
      .executeTakeFirstOrThrow();
    expect(JSON.parse(row.value)).toEqual({
      v: 1,
      value: { [NORTHWIND]: identity },
    });
  });

  it("leaves the current organisation unset on a Mac attached to none", async () => {
    await new DatabaseMigrator(db, migrationsBefore("0048")).migrateToLatest();
    await db
      .insertInto("sync_organisation")
      .values(organisation(CONTOSO, false))
      .execute();

    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

    await expect(
      db
        .selectFrom("preference")
        .select("value")
        .where("name", "=", "currentOrganisation")
        .executeTakeFirst(),
    ).resolves.toBeUndefined();
  });
});
