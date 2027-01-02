import type { DatabaseDialectPort } from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/in-memory-database-dialect.adapter";
import { PostgresDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/postgres-database-dialect.adapter";
import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import {
  NOTE_COLUMNS,
  noteMigration,
  noteMigrations,
} from "@repo/core/test-utils/note/note.table";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import {
  checkPostgresTables,
  checkSqliteTables,
  compareSyncedTables,
  describePostgres,
  describeSqlite,
} from "@repo/core/test-utils/synced-schema";
import {
  DatabaseMigrator,
  type Migrations,
} from "@repo/db/migrator/database-migrator";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { SyncedTableColumns } from "@repo/db/synced-table/synced-table";
import { SYNCED_COLUMNS } from "@repo/db/synced/synced.database";
import type { ColumnsByTable } from "@repo/db/table-columns/table-columns";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

async function on<Result>(
  dialect: DatabaseDialectPort,
  use: (db: Kysely<unknown>) => Promise<Result>,
): Promise<Result> {
  const db = new Kysely<unknown>({
    dialect: dialect.createDialect(new FakeLoggerAdapter()),
  });
  try {
    return await use(db);
  } finally {
    await db.destroy();
  }
}

function migrated<Result>(options: {
  dialect: DatabaseDialectPort;
  migrations: Migrations;
  read: (db: Kysely<unknown>) => Promise<Result>;
}): Promise<Result> {
  return on(options.dialect, async (db) => {
    await new DatabaseMigrator(db, options.migrations).migrateToLatest();
    return options.read(db);
  });
}

function withSyncSeq(
  migrations: Migrations,
  column: { type: "bigint" | "integer"; nullable: boolean },
): Migrations {
  return {
    ...migrations,
    "0002-add-sync-seq": {
      up: async (db: Kysely<unknown>) => {
        await db.schema
          .alterTable("note")
          .addColumn("sync_seq", column.type, (added) =>
            column.nullable ? added : added.notNull().defaultTo(0),
          )
          .execute();
      },
    },
  };
}

describe("the synced tables of the two migration lists", () => {
  let container: StartedPostgreSqlContainer;
  let postgres: () => DatabaseDialectPort;

  beforeAll(async () => {
    container = await startPostgres();
    const connectionString = container.getConnectionUri();
    postgres = () => new PostgresDatabaseDialectAdapter({ connectionString });
  });

  afterAll(async () => {
    await container?.stop();
  });

  beforeEach(async () => {
    await on(postgres(), async (db) => {
      await sql`drop schema public cascade`.execute(db);
      await sql`create schema public`.execute(db);
    });
  });

  async function compare(options: {
    sqlite: Migrations;
    postgres: Migrations;
    synced: ColumnsByTable;
  }): Promise<string[]> {
    return compareSyncedTables({
      sqlite: await migrated({
        dialect: new InMemoryDatabaseDialectAdapter(),
        migrations: options.sqlite,
        read: describeSqlite,
      }),
      postgres: await migrated({
        dialect: postgres(),
        migrations: options.postgres,
        read: describePostgres,
      }),
      synced: options.synced,
    });
  }

  it("match column for column, and match the interfaces of SyncedDatabase", async () => {
    await expect(
      compare({
        sqlite: sqliteMigrations,
        postgres: postgresMigrations,
        synced: SYNCED_COLUMNS,
      }),
    ).resolves.toEqual([]);
  });

  it("accept a synced table written the same way on both databases", async () => {
    await expect(
      compare({
        sqlite: noteMigrations("sqlite"),
        postgres: noteMigrations("postgres"),
        synced: NOTE_COLUMNS,
      }),
    ).resolves.toEqual([]);
  });

  it("report every column whose type, nullability or default drifted between the lists", async () => {
    const drifted: Migrations = {
      "0001-create-note": {
        up: async (db: Kysely<unknown>) => {
          await new SyncedTableColumns("postgres")
            .addTo(db.schema.createTable("note"))
            .addColumn("body", "text")
            .addColumn("pinned", "boolean", (column) =>
              column.notNull().defaultTo(sql`true`),
            )
            .addColumn("labels", "text", (column) => column.notNull())
            .addColumn("extra", "integer")
            .execute();
        },
      },
    };

    await expect(
      compare({
        sqlite: noteMigrations("sqlite"),
        postgres: drifted,
        synced: NOTE_COLUMNS,
      }),
    ).resolves.toEqual([
      "note.body is not null on SQLite but nullable on Postgres",
      "note.body is nullable in the databases but not null in its interface",
      "note.body is optional on insert in the databases but required in its interface",
      "note.extra is missing from the TypeScript interface and SQLite",
      "note.labels is text on Postgres, which reads as text in TypeScript, but its interface says json",
      "note.pinned defaults to false on SQLite but true on Postgres",
    ]);
  });

  it("report an interface that lies about the tables both lists create", async () => {
    const lying: ColumnsByTable = {
      note: {
        ...NOTE_COLUMNS.note,
        pinned: { kind: "text", nullable: false, optional: false },
      },
    };

    await expect(
      compare({
        sqlite: noteMigrations("sqlite"),
        postgres: noteMigrations("postgres"),
        synced: lying,
      }),
    ).resolves.toEqual([
      "note.pinned is boolean on Postgres, which reads as boolean in TypeScript, but its interface says text",
      "note.pinned is optional on insert in the databases but required in its interface",
    ]);
  });

  it("give every synced table the server's sync_seq on Postgres alone", async () => {
    const tables = await migrated({
      dialect: postgres(),
      migrations: postgresMigrations,
      read: describePostgres,
    });

    for (const table of Object.keys(SYNCED_COLUMNS)) {
      expect(tables.get(table)?.get("sync_seq")).toEqual({
        type: "bigint",
        nullable: false,
        default: "0",
      });
    }
  });

  it("give the tables the server prunes a pruned_through on Postgres alone", async () => {
    const tables = await migrated({
      dialect: postgres(),
      migrations: postgresMigrations,
      read: describePostgres,
    });

    const holders = Object.keys(SYNCED_COLUMNS).filter((table) =>
      tables.get(table)?.has("pruned_through"),
    );
    expect(holders.toSorted()).toEqual([
      "comment",
      "comment_thread",
      "document",
    ]);
  });

  it("give the tasks alone an archive_seen_at, on Postgres alone", async () => {
    const tables = await migrated({
      dialect: postgres(),
      migrations: postgresMigrations,
      read: describePostgres,
    });

    const holders = Object.keys(SYNCED_COLUMNS).filter((table) =>
      tables.get(table)?.has("archive_seen_at"),
    );
    expect(holders).toEqual(["task"]);
  });

  it("accept a column only the server has, typed as the server reads it", async () => {
    await expect(
      compare({
        sqlite: noteMigrations("sqlite"),
        postgres: withSyncSeq(noteMigrations("postgres"), {
          type: "bigint",
          nullable: false,
        }),
        synced: NOTE_COLUMNS,
      }),
    ).resolves.toEqual([]);
  });

  it("report a server-only column that is mistyped, nullable, or also on SQLite or in the interface", async () => {
    const declared: ColumnsByTable = {
      note: {
        ...NOTE_COLUMNS.note,
        sync_seq: { kind: "number", nullable: false, optional: true },
      },
    };

    await expect(
      compare({
        sqlite: withSyncSeq(noteMigrations("sqlite"), {
          type: "integer",
          nullable: false,
        }),
        postgres: withSyncSeq(noteMigrations("postgres"), {
          type: "integer",
          nullable: true,
        }),
        synced: declared,
      }),
    ).resolves.toEqual([
      "note.sync_seq belongs to the server alone, so it must be missing from the TypeScript interface and SQLite",
      "note.sync_seq is integer nullable on Postgres, but the server reads it as bigint not null",
    ]);
  });

  it("report a table both lists create that SyncedDatabase forgot", async () => {
    await expect(
      compare({
        sqlite: noteMigrations("sqlite"),
        postgres: noteMigrations("postgres"),
        synced: {},
      }),
    ).resolves.toEqual([
      "note exists on both databases but is not in SyncedDatabase: add its type and columns to packages/db/src/synced/, or keep it on one database",
    ]);
  });

  it("leave every table STRICT on SQLite, keyed by a key that is never null, with each foreign key indexed and no constraint left NOT VALID", async () => {
    await expect(
      migrated({
        dialect: new InMemoryDatabaseDialectAdapter(),
        migrations: {
          ...sqliteMigrations,
          "9999-create-note": noteMigration("sqlite"),
        },
        read: checkSqliteTables,
      }),
    ).resolves.toEqual([]);
    await expect(
      migrated({
        dialect: postgres(),
        migrations: {
          ...postgresMigrations,
          "9999-create-note": noteMigration("postgres"),
        },
        read: checkPostgresTables,
      }),
    ).resolves.toEqual([]);
  });

  it("report a SQLite table that is not STRICT, a nullable primary key and a foreign key without an index", async () => {
    const careless: Migrations = {
      "0001-create-careless": {
        up: async (db: Kysely<unknown>) => {
          await sql`create table parent (id text primary key not null) strict`.execute(
            db,
          );
          await sql`create table loose (key text primary key, parent_id text references parent (id))`.execute(
            db,
          );
          await sql`create table counted (id integer primary key, parent_id text references parent (id)) strict`.execute(
            db,
          );
          await sql`create index counted_parent on counted (parent_id)`.execute(
            db,
          );
        },
      },
    };

    await expect(
      migrated({
        dialect: new InMemoryDatabaseDialectAdapter(),
        migrations: careless,
        read: checkSqliteTables,
      }),
    ).resolves.toEqual([
      "loose is not STRICT: SQLite would store a value of any type in its columns; end its createTable with .modifyEnd(sql`strict`) (ADR-0040)",
      "loose.key is part of the primary key but nullable: SQLite lets a non-integer primary key hold null, so add notNull()",
      "loose(parent_id) is a foreign key without an index: a delete or an update of the row it points at scans the whole table; create an index that starts with these columns",
    ]);
  });

  it("report a Postgres constraint left NOT VALID and a foreign key without an index", async () => {
    const careless: Migrations = {
      "0001-create-careless": {
        up: async (db: Kysely<unknown>) => {
          await sql`create table parent (id text primary key)`.execute(db);
          await sql`create table child (id text primary key, parent_id text)`.execute(
            db,
          );
          await sql`alter table child add constraint child_parent foreign key (parent_id) references parent (id) not valid`.execute(
            db,
          );
          await sql`create table indexed (id text primary key, parent_id text references parent (id))`.execute(
            db,
          );
          await sql`create index indexed_parent on indexed (parent_id)`.execute(
            db,
          );
        },
      },
    };

    await expect(
      migrated({
        dialect: postgres(),
        migrations: careless,
        read: checkPostgresTables,
      }),
    ).resolves.toEqual([
      "child.child_parent is still NOT VALID: a migration added it without the later one that validates it (ADR-0004)",
      "child.child_parent is a foreign key without an index: a delete or an update of the row it points at scans the whole table; create an index that starts with its columns",
    ]);
  });
});
