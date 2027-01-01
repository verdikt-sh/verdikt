import {
  BetterSqliteClient,
  type OpenedSqlite,
} from "@repo/core/modules/database/adapters/database-dialect/better-sqlite.client";
import type { DatabaseDialectPort } from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/in-memory-database-dialect.adapter";
import { SQLITE_PRAGMAS } from "@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter";
import {
  DatabaseMigrator,
  type Migrations,
} from "@repo/db/migrator/database-migrator";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import Database from "better-sqlite3";
import { Kysely, SqliteDialect } from "kysely";

class CopyingSqliteClient extends BetterSqliteClient {
  public constructor(private readonly image: Buffer) {
    super();
  }

  public override open(
    _filename: string,
    pragmas: readonly string[],
  ): OpenedSqlite {
    return super.open(this.image, pragmas);
  }
}

let migratedImage: Promise<Buffer> | null = null;

async function migrateOnce(): Promise<Buffer> {
  const database = new Database(":memory:");
  for (const pragma of SQLITE_PRAGMAS) {
    database.pragma(pragma);
  }
  const db = new Kysely<unknown>({ dialect: new SqliteDialect({ database }) });
  try {
    await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
    return database.serialize();
  } finally {
    await db.destroy();
  }
}

export async function alreadyMigrated(
  dialect: DatabaseDialectPort,
  migrations: Migrations | null,
): Promise<DatabaseDialectPort> {
  if (
    !(dialect instanceof InMemoryDatabaseDialectAdapter) ||
    migrations !== sqliteMigrations
  ) {
    return dialect;
  }
  migratedImage ??= migrateOnce();
  return new InMemoryDatabaseDialectAdapter(
    new CopyingSqliteClient(await migratedImage),
  );
}
