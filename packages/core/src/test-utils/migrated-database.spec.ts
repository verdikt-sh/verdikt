import { InMemoryDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/in-memory-database-dialect.adapter";
import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import {
  type CoreTestingModule,
  createCoreTestingModule,
} from "@repo/core/test-utils/core-testing";
import { noteMigration } from "@repo/core/test-utils/note/note.table";
import { wholeDatabaseOf } from "@repo/core/test-utils/whole-database";
import {
  DatabaseMigrator,
  type Migrations,
} from "@repo/db/migrator/database-migrator";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { Kysely, sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";

const SETTINGS = [
  "application_id",
  "auto_vacuum",
  "busy_timeout",
  "cache_size",
  "defer_foreign_keys",
  "encoding",
  "foreign_keys",
  "journal_mode",
  "journal_size_limit",
  "legacy_alter_table",
  "page_size",
  "recursive_triggers",
  "synchronous",
  "temp_store",
  "user_version",
];

async function settingsOf(db: Kysely<unknown>): Promise<unknown[]> {
  const settings: unknown[] = [];
  for (const name of SETTINGS) {
    const { rows } = await sql.raw(`pragma ${name}`).execute(db);
    settings.push({ name, rows });
  }
  return settings;
}

async function schemaOf(db: Kysely<unknown>): Promise<unknown[]> {
  const { rows } =
    await sql`select type, name, tbl_name, sql from sqlite_master order by type, name`.execute(
      db,
    );
  return rows;
}

function appliedIn({ logger }: CoreTestingModule): unknown {
  return logger.entries.find(({ message }) => message === "database migrated")
    ?.fields;
}

describe("the database of a core testing module", () => {
  const opened: CoreTestingModule[] = [];

  afterEach(async () => {
    for (const { module } of opened.splice(0)) {
      await module.close();
    }
  });

  async function boot(migrations: Migrations) {
    const booted = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      migrations,
    });
    opened.push(booted);
    return { booted, db: wholeDatabaseOf(booted.module) };
  }

  it("does not replay the app's migrations at each boot", async () => {
    const { booted } = await boot(sqliteMigrations);

    expect(appliedIn(booted)).toEqual({ kind: "sqlite", applied: [] });
  });

  it("has the settings, the schema and the applied migrations of a database migrated on the spot", async () => {
    const migrated = new Kysely<unknown>({
      dialect: new InMemoryDatabaseDialectAdapter().createDialect(
        new FakeLoggerAdapter(),
      ),
    });
    const migrator = new DatabaseMigrator(migrated, sqliteMigrations);
    await migrator.migrateToLatest();

    const { db } = await boot(sqliteMigrations);

    await expect(settingsOf(db)).resolves.toEqual(await settingsOf(migrated));
    await expect(schemaOf(db)).resolves.toEqual(await schemaOf(migrated));
    await expect(
      new DatabaseMigrator(db, sqliteMigrations).state(),
    ).resolves.toEqual(await migrator.state());
    await migrated.destroy();
  });

  it("is its own: what one test writes, the next one never sees", async () => {
    const first = await boot(sqliteMigrations);
    const second = await boot(sqliteMigrations);

    await sql`create table left_behind (id text) strict`.execute(first.db);
    const third = await boot(sqliteMigrations);

    for (const { db } of [second, third]) {
      await expect(sql`select * from left_behind`.execute(db)).rejects.toThrow(
        /no such table/,
      );
    }
  });

  it("applies the migrations a spec brings, the app's own among them or not", async () => {
    const note = { "9999-note": noteMigration("sqlite") };
    const alone = await boot(note);
    const added = await boot({ ...sqliteMigrations, ...note });

    expect(appliedIn(alone.booted)).toEqual({
      kind: "sqlite",
      applied: ["9999-note"],
    });
    expect(appliedIn(added.booted)).toEqual({
      kind: "sqlite",
      applied: [...Object.keys(sqliteMigrations), "9999-note"],
    });
  });
});
