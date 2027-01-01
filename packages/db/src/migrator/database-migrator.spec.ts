import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  DatabaseFromNewerVersionError,
  DatabaseMigrator,
  ForeignKeyViolationError,
  MigrationFailedError,
  type Migrations,
} from "@repo/db/migrator/database-migrator";
import * as createPreference from "@repo/db/sqlite/migrations/0001-create-preference";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import Database from "better-sqlite3";
import { Kysely, SqliteDialect, sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const createTable = (name: string) => ({
  up: async (database: Kysely<unknown>) => {
    await sql
      .raw(`create table ${name} (id text primary key)`)
      .execute(database);
  },
});

const failing = {
  up: async () => {
    throw new Error("boom");
  },
};

function gate(): { promise: Promise<void>; resolve: () => void } {
  const settlers: (() => void)[] = [];
  const promise = new Promise<void>((settle) => {
    settlers.push(settle);
  });
  return {
    promise,
    resolve: () => {
      for (const settle of settlers) {
        settle();
      }
    },
  };
}

function open(filename: string, busyTimeoutMs = 5000): Kysely<any> {
  return new Kysely({
    dialect: new SqliteDialect({
      database: () => {
        const database = new Database(filename);
        database.pragma("journal_mode = WAL");
        database.pragma("foreign_keys = ON");
        database.pragma(`busy_timeout = ${busyTimeoutMs}`);
        return Promise.resolve(database);
      },
    }),
  });
}

async function userTables(db: Kysely<any>): Promise<string[]> {
  const tables = await db.introspection.getTables();
  return tables.map((table) => table.name).toSorted();
}

async function bookkeeping(db: Kysely<any>): Promise<string[]> {
  const tables = await db.introspection.getTables({
    withInternalKyselyTables: true,
  });
  if (!tables.some((table) => table.name === "kysely_migration")) {
    return [];
  }
  const rows = await db
    .selectFrom("kysely_migration")
    .select("name")
    .orderBy("name")
    .execute();
  return rows.map((row: { name: string }) => row.name);
}

async function foreignKeys(db: Kysely<any>): Promise<number | undefined> {
  const { rows } = await sql<{
    foreign_keys: number;
  }>`pragma foreign_keys`.execute(db);
  return rows[0]?.foreign_keys;
}

describe("DatabaseMigrator", () => {
  let directory: string;
  let filename: string;
  let db: Kysely<any>;
  const opened: Kysely<any>[] = [];

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "verdikt-migrator-"));
    filename = join(directory, "app.db");
    db = open(filename);
    opened.push(db);
  });

  afterEach(async () => {
    for (const database of opened.splice(0)) {
      await database.destroy();
    }
    rmSync(directory, { recursive: true, force: true });
  });

  it("applies the migrations in the order of their names", async () => {
    const migrator = new DatabaseMigrator(db, {
      "0002-second": createTable("second"),
      "0001-first": createTable("first"),
    });

    await expect(migrator.migrateToLatest()).resolves.toEqual([
      "0001-first",
      "0002-second",
    ]);
    await expect(userTables(db)).resolves.toEqual(["first", "second"]);
  });

  it("applies nothing the second time", async () => {
    const migrations = { "0001-first": createTable("first") };
    await new DatabaseMigrator(db, migrations).migrateToLatest();

    await expect(
      new DatabaseMigrator(db, migrations).migrateToLatest(),
    ).resolves.toEqual([]);
  });

  it("lists the migrations not applied yet", async () => {
    await new DatabaseMigrator(db, {
      "0001-first": createTable("first"),
    }).migrateToLatest();

    await expect(
      new DatabaseMigrator(db, {
        "0001-first": createTable("first"),
        "0002-second": createTable("second"),
      }).state(),
    ).resolves.toEqual({ executed: ["0001-first"], pending: ["0002-second"] });
  });

  it("names the migration that failed", async () => {
    const migrator = new DatabaseMigrator(db, {
      "0001-first": createTable("first"),
      "0002-broken": {
        up: async (database) => {
          await sql.raw("create tabel broken").execute(database);
        },
      },
    });

    await expect(migrator.migrateToLatest()).rejects.toThrow(
      MigrationFailedError,
    );
    await expect(migrator.migrateToLatest()).rejects.toThrow(/0002-broken/);
  });

  describe("on SQLite", () => {
    it("leaves a fresh file empty when a migration of the run fails", async () => {
      await expect(
        new DatabaseMigrator(db, {
          "0001-first": createTable("first"),
          "0002-second": createTable("second"),
          "0003-broken": failing,
        }).migrateToLatest(),
      ).rejects.toThrow(/0003-broken/);

      await expect(userTables(db)).resolves.toEqual([]);
      await expect(bookkeeping(db)).resolves.toEqual([]);
    });

    it("keeps the schema and bookkeeping of earlier runs when a later run fails", async () => {
      await new DatabaseMigrator(db, {
        "0001-first": createTable("first"),
      }).migrateToLatest();

      await expect(
        new DatabaseMigrator(db, {
          "0001-first": createTable("first"),
          "0002-second": createTable("second"),
          "0003-broken": failing,
        }).migrateToLatest(),
      ).rejects.toThrow(MigrationFailedError);

      await expect(userTables(db)).resolves.toEqual(["first"]);
      await expect(bookkeeping(db)).resolves.toEqual(["0001-first"]);
    });

    it("keeps nothing of a run when the file is reopened after it failed", async () => {
      await expect(
        new DatabaseMigrator(db, {
          "0001-first": createTable("first"),
          "0002-broken": failing,
        }).migrateToLatest(),
      ).rejects.toThrow(MigrationFailedError);
      await db.destroy();
      opened.splice(0);

      const reopened = open(filename);
      opened.push(reopened);

      await expect(userTables(reopened)).resolves.toEqual([]);
      await expect(bookkeeping(reopened)).resolves.toEqual([]);
    });

    it("rejects a run that leaves a row pointing at nothing", async () => {
      await expect(
        new DatabaseMigrator(db, {
          "0001-parent": createTable("parent"),
          "0002-child": {
            up: async (database: Kysely<unknown>) => {
              await sql`create table child (id text primary key, parent_id text not null references parent (id))`.execute(
                database,
              );
              await sql`insert into child (id, parent_id) values ('c1', 'missing')`.execute(
                database,
              );
            },
          },
        }).migrateToLatest(),
      ).rejects.toThrow(ForeignKeyViolationError);

      await expect(userTables(db)).resolves.toEqual([]);
      await expect(bookkeeping(db)).resolves.toEqual([]);
    });

    it("lets a run rebuild a referenced table and turns foreign keys back on", async () => {
      const child = {
        up: async (database: Kysely<unknown>) => {
          await sql`create table child (id text primary key, parent_id text not null references parent (id))`.execute(
            database,
          );
          await sql`insert into parent (id) values ('p1')`.execute(database);
          await sql`insert into child (id, parent_id) values ('c1', 'p1')`.execute(
            database,
          );
        },
      };
      await new DatabaseMigrator(db, {
        "0001-parent": createTable("parent"),
        "0002-child": child,
      }).migrateToLatest();

      await new DatabaseMigrator(db, {
        "0001-parent": createTable("parent"),
        "0002-child": child,
        "0003-rebuild-parent": {
          up: async (database: Kysely<unknown>) => {
            await sql`create table parent_next (id text primary key, name text)`.execute(
              database,
            );
            await sql`insert into parent_next (id) select id from parent`.execute(
              database,
            );
            await sql`drop table parent`.execute(database);
            await sql`alter table parent_next rename to parent`.execute(
              database,
            );
          },
        },
      }).migrateToLatest();

      await expect(foreignKeys(db)).resolves.toBe(1);
      await expect(
        sql`insert into child (id, parent_id) values ('c2', 'missing')`.execute(
          db,
        ),
      ).rejects.toThrow(/FOREIGN KEY/);
    });

    it("turns foreign keys back on after a failed run", async () => {
      await expect(
        new DatabaseMigrator(db, {
          "0001-broken": failing,
        }).migrateToLatest(),
      ).rejects.toThrow(MigrationFailedError);

      await expect(foreignKeys(db)).resolves.toBe(1);
    });

    it("lets only one connection migrate the file at a time", async () => {
      const held = gate();
      const running = gate();
      const migrations: Migrations = {
        "0001-slow": {
          up: async (database: Kysely<unknown>) => {
            await createTable("slow").up(database);
            running.resolve();
            await held.promise;
          },
        },
      };
      const first = new DatabaseMigrator(db, migrations).migrateToLatest();
      await running.promise;
      const other = open(filename, 0);
      opened.push(other);

      await expect(
        new DatabaseMigrator(other, migrations).migrateToLatest(),
      ).rejects.toThrow(/locked|busy/i);

      held.resolve();
      await expect(first).resolves.toEqual(["0001-slow"]);
      await expect(
        new DatabaseMigrator(other, migrations).migrateToLatest(),
      ).resolves.toEqual([]);
    });
  });

  describe("the host's own list", () => {
    it("rebuilds a released preference table as STRICT, keeping every row", async () => {
      await new DatabaseMigrator(db, {
        "0001-create-preference": createPreference,
      }).migrateToLatest();
      await sql`insert into preference (name, value, created_at, updated_at) values ('theme', '{"v":1,"value":"dark"}', '2026-11-01T00:00:00.000Z', '2026-11-02T00:00:00.000Z')`.execute(
        db,
      );

      const throughThePreferenceRebuild = Object.fromEntries(
        Object.entries(sqliteMigrations).filter(
          ([name]) => name <= "0004-replace-preference",
        ),
      );

      await expect(
        new DatabaseMigrator(db, throughThePreferenceRebuild).migrateToLatest(),
      ).resolves.toEqual([
        "0002-create-strict-preference",
        "0003-copy-preference-rows",
        "0004-replace-preference",
      ]);

      await expect(userTables(db)).resolves.toEqual(["preference"]);
      const { rows: strict } = await sql<{
        strict: number;
      }>`select strict from pragma_table_list where name = 'preference'`.execute(
        db,
      );
      expect(strict).toEqual([{ strict: 1 }]);
      await expect(
        db.selectFrom("preference").selectAll().execute(),
      ).resolves.toEqual([
        {
          name: "theme",
          value: '{"v":1,"value":"dark"}',
          created_at: "2026-11-01T00:00:00.000Z",
          updated_at: "2026-11-02T00:00:00.000Z",
        },
      ]);
    });

    it("creates the member directory as a STRICT table", async () => {
      const throughTheMemberDirectory = Object.fromEntries(
        Object.entries(sqliteMigrations).filter(
          ([name]) => name <= "0030-create-member-directory",
        ),
      );

      await new DatabaseMigrator(
        db,
        throughTheMemberDirectory,
      ).migrateToLatest();

      await expect(userTables(db)).resolves.toContain("member_directory");
      const { rows: strict } = await sql<{
        strict: number;
      }>`select strict from pragma_table_list where name = 'member_directory'`.execute(
        db,
      );
      expect(strict).toEqual([{ strict: 1 }]);
    });

    it("creates the calls of the tools as a STRICT table", async () => {
      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

      const { rows } = await sql<{
        strict: number;
      }>`select strict from pragma_table_list where name in ('tool_call', 'left_out_tool')`.execute(
        db,
      );
      expect(rows).toEqual([{ strict: 1 }, { strict: 1 }]);
    });

    it("creates the tasks taken back from an organisation as a STRICT table", async () => {
      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

      const { rows } = await sql<{
        strict: number;
      }>`select strict from pragma_table_list where name = 'returned_task'`.execute(
        db,
      );
      expect(rows).toEqual([{ strict: 1 }]);
    });

    it("adds who wrote a comment to a database that already has the automations", async () => {
      const throughTheToolConversations = Object.fromEntries(
        Object.entries(sqliteMigrations).filter(
          ([name]) => name <= "0088-add-flow-conversation-kind",
        ),
      );
      await new DatabaseMigrator(
        db,
        throughTheToolConversations,
      ).migrateToLatest();

      const throughTheWriters = Object.fromEntries(
        Object.entries(sqliteMigrations).filter(
          ([name]) => name <= "0089-add-comment-written-with",
        ),
      );
      await expect(
        new DatabaseMigrator(db, throughTheWriters).migrateToLatest(),
      ).resolves.toEqual(["0089-add-comment-written-with"]);

      const { rows } = await sql<{
        name: string;
      }>`select name from pragma_table_info('comment') where name = 'written_with'`.execute(
        db,
      );
      expect(rows).toHaveLength(1);
    });

    it("creates the labels of the tasks as a STRICT table, with one value for each key of a task", async () => {
      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
      const label = (value: string) =>
        sql`insert into task_label (task_id, key, org_id, value, origin_kind, set_by, set_at) values ('task-1', 'client', 'org-1', ${value}, 'hand', 'me', 'a')`.execute(
          db,
        );

      const { rows } = await sql<{
        strict: number;
      }>`select strict from pragma_table_list where name = 'task_label'`.execute(
        db,
      );
      expect(rows).toEqual([{ strict: 1 }]);
      await label("acme");
      await expect(label("nova")).rejects.toThrow(/unique/iu);
    });

    it("creates the label names as a STRICT table, indexed by organisation", async () => {
      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

      const { rows } = await sql<{
        strict: number;
        indexed: string;
      }>`select strict, (select group_concat(name) from pragma_index_info('known_label_name_org_id_index')) as indexed from pragma_table_list where name = 'known_label_name'`.execute(
        db,
      );
      expect(rows).toEqual([{ strict: 1, indexed: "org_id" }]);
    });

    it("creates the rows of other members apart, as STRICT tables", async () => {
      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

      const { rows } = await sql<{
        name: string;
        strict: number;
      }>`select name, strict from pragma_table_list where name in ('member_task', 'member_document', 'member_task_outside', 'member_comment_thread', 'member_comment', 'comment_resolution_outbox') order by name`.execute(
        db,
      );
      expect(rows).toEqual([
        { name: "comment_resolution_outbox", strict: 1 },
        { name: "member_comment", strict: 1 },
        { name: "member_comment_thread", strict: 1 },
        { name: "member_document", strict: 1 },
        { name: "member_task", strict: 1 },
        { name: "member_task_outside", strict: 1 },
      ]);
    });

    it("moves every pull cursor back to 0 and keeps the rest of the row", async () => {
      const beforeTheReset = Object.fromEntries(
        Object.entries(sqliteMigrations).filter(
          ([name]) => name < "0033-reset-pull-cursor",
        ),
      );
      await new DatabaseMigrator(db, beforeTheReset).migrateToLatest();
      await sql`insert into sync_organisation (org_id, owner, client_id, attached, stage, last_mutation_id, cursor, created_at, updated_at) values ('org-1', 'me', 'client-1', 1, 'live', 7, 42, '2026-11-01T00:00:00.000Z', '2026-11-02T00:00:00.000Z')`.execute(
        db,
      );

      const throughTheReset = Object.fromEntries(
        Object.entries(sqliteMigrations).filter(
          ([name]) => name <= "0033-reset-pull-cursor",
        ),
      );
      await expect(
        new DatabaseMigrator(db, throughTheReset).migrateToLatest(),
      ).resolves.toEqual(["0033-reset-pull-cursor"]);

      await expect(
        db
          .selectFrom("sync_organisation")
          .select([
            "org_id",
            "owner",
            "client_id",
            "attached",
            "stage",
            "last_mutation_id",
            "cursor",
            "created_at",
            "updated_at",
          ])
          .execute(),
      ).resolves.toEqual([
        {
          org_id: "org-1",
          owner: "me",
          client_id: "client-1",
          attached: 1,
          stage: "live",
          last_mutation_id: 7,
          cursor: 0,
          created_at: "2026-11-01T00:00:00.000Z",
          updated_at: "2026-11-02T00:00:00.000Z",
        },
      ]);
    });

    it("creates the picked-up tasks as a STRICT table, and drops the shared folder links", async () => {
      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

      const { rows } = await sql<{
        name: string;
        strict: number;
      }>`select name, strict from pragma_table_list where name in ('picked_up_task', 'shared_folder')`.execute(
        db,
      );
      expect(rows).toEqual([{ name: "picked_up_task", strict: 1 }]);
    });

    it("gives the picked-up tasks their member's task folder and when they were put down, both empty on the rows already there", async () => {
      const beforeTheFolder = Object.fromEntries(
        Object.entries(sqliteMigrations).filter(
          ([name]) => name <= "0039-create-picked-up-task",
        ),
      );
      await new DatabaseMigrator(db, beforeTheFolder).migrateToLatest();
      await sql`insert into picked_up_task (task_id, org_id, member_id, member_name, title, repo_name, created_at) values ('task-1', 'org-1', 'member-1', 'Grace', 'Ship the sync', 'platform', '2026-11-20T10:00:00.000Z')`.execute(
        db,
      );

      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

      await expect(
        db
          .selectFrom("picked_up_task")
          .select(["task_id", "title", "task_folder", "put_down_at"])
          .execute(),
      ).resolves.toEqual([
        {
          task_id: "task-1",
          title: "Ship the sync",
          task_folder: null,
          put_down_at: null,
        },
      ]);
    });

    it("gives the member tasks and the picked-up tasks the member task's state, on for the rows already there, and pulls everything again", async () => {
      const beforeTheState = Object.fromEntries(
        Object.entries(sqliteMigrations).filter(
          ([name]) => name <= "0040-add-picked-up-task-folder",
        ),
      );
      await new DatabaseMigrator(db, beforeTheState).migrateToLatest();
      await sql`insert into member_task (id, org_id, owner, title, repo_name, created_at, updated_at) values ('task-1', 'org-1', 'member-1', 'Ship the sync', 'platform', '2026-11-20T10:00:00.000Z', '2026-11-20T10:00:00.000Z')`.execute(
        db,
      );
      await sql`insert into picked_up_task (task_id, org_id, member_id, member_name, title, repo_name, created_at) values ('task-1', 'org-1', 'member-1', 'Grace', 'Ship the sync', 'platform', '2026-11-20T10:00:00.000Z')`.execute(
        db,
      );
      await sql`insert into sync_organisation (org_id, owner, client_id, attached, stage, last_mutation_id, cursor, created_at, updated_at) values ('org-1', 'me', 'client-1', 1, 'live', 7, 42, '2026-11-01T00:00:00.000Z', '2026-11-02T00:00:00.000Z')`.execute(
        db,
      );

      await expect(
        new DatabaseMigrator(db, sqliteMigrations).migrateToLatest(),
      ).resolves.toEqual(
        expect.arrayContaining([
          "0041-share-member-task-state",
          "0042-pull-member-task-state",
        ]),
      );

      await expect(
        db.selectFrom("member_task").select(["id", "state"]).execute(),
      ).resolves.toEqual([{ id: "task-1", state: "on" }]);
      await expect(
        db
          .selectFrom("picked_up_task")
          .select(["task_id", "member_task_state"])
          .execute(),
      ).resolves.toEqual([{ task_id: "task-1", member_task_state: "on" }]);
      await expect(
        db.selectFrom("sync_organisation").select(["cursor"]).execute(),
      ).resolves.toEqual([{ cursor: 0 }]);
    });

    it("gives the picked-up tasks a state of their own, on unless put down or ended", async () => {
      const beforeTheState = Object.fromEntries(
        Object.entries(sqliteMigrations).filter(
          ([name]) => name < "0051-add-picked-up-task-state",
        ),
      );
      await new DatabaseMigrator(db, beforeTheState).migrateToLatest();
      await sql`insert into picked_up_task (task_id, org_id, member_id, member_name, title, repo_name, member_task_state, put_down_at, created_at) values
        ('task-on', 'org-1', 'member-1', 'Grace', 'Ship the sync', 'platform', 'on', null, '2026-11-20T10:00:00.000Z'),
        ('task-member-off', 'org-1', 'member-1', 'Grace', 'Ship the sync', 'platform', 'off', null, '2026-11-20T10:00:00.000Z'),
        ('task-put-down', 'org-1', 'member-1', 'Grace', 'Ship the sync', 'platform', 'on', '2026-11-21T10:00:00.000Z', '2026-11-20T10:00:00.000Z'),
        ('task-archived', 'org-1', 'member-1', 'Grace', 'Ship the sync', 'platform', 'archived', null, '2026-11-20T10:00:00.000Z'),
        ('task-gone', 'org-1', 'member-1', 'Grace', 'Ship the sync', 'platform', 'gone', null, '2026-11-20T10:00:00.000Z')`.execute(
        db,
      );

      await expect(
        new DatabaseMigrator(db, sqliteMigrations).migrateToLatest(),
      ).resolves.toEqual(
        expect.arrayContaining([
          "0051-add-picked-up-task-state",
          "0052-turn-off-put-down-and-ended-picked-up-tasks",
        ]),
      );

      await expect(
        db
          .selectFrom("picked_up_task")
          .select(["task_id", "state"])
          .orderBy("task_id")
          .execute(),
      ).resolves.toEqual([
        { task_id: "task-archived", state: "off" },
        { task_id: "task-gone", state: "off" },
        { task_id: "task-member-off", state: "on" },
        { task_id: "task-on", state: "on" },
        { task_id: "task-put-down", state: "off" },
      ]);
    });

    it("counts the tasks already picked up as turned at the migration", async () => {
      const before = Object.fromEntries(
        Object.entries(sqliteMigrations).filter(
          ([name]) => name < "0114-add-picked-up-task-updated-at",
        ),
      );
      await new DatabaseMigrator(db, before).migrateToLatest();
      await sql`insert into picked_up_task (task_id, org_id, member_id, member_name, title, repo_name, created_at) values ('task-1', 'org-1', 'member-1', 'Grace', 'Ship the sync', 'platform', '2020-11-20T10:00:00.000Z')`.execute(
        db,
      );
      const start = new Date().toISOString();

      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

      const { updated_at: turned } = await db
        .selectFrom("picked_up_task")
        .select("updated_at")
        .executeTakeFirstOrThrow();
      expect(turned >= start).toBe(true);
      expect(turned <= new Date().toISOString()).toBe(true);
    });

    it("creates the index of member document copies as a STRICT table keyed by task and path", async () => {
      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

      const { rows } = await sql<{
        strict: number;
      }>`select strict from pragma_table_list where name = 'member_document_copy'`.execute(
        db,
      );
      const { rows: keys } = await sql<{
        name: string;
        pk: number;
      }>`select name, pk from pragma_table_info('member_document_copy') where pk > 0 order by pk`.execute(
        db,
      );
      expect(rows).toEqual([{ strict: 1 }]);
      expect(keys).toEqual([
        { name: "task_id", pk: 1 },
        { name: "path", pk: 2 },
      ]);
    });

    it("counts the member document copies already there as opened at the migration, and creates the released documents as a STRICT table", async () => {
      const names = Object.keys(sqliteMigrations).toSorted();
      const opening = names.findIndex((name) =>
        name.endsWith("-add-member-document-opening"),
      );
      await new DatabaseMigrator(
        db,
        Object.fromEntries(
          Object.entries(sqliteMigrations).filter(([name]) =>
            names.slice(0, opening).includes(name),
          ),
        ),
      ).migrateToLatest();
      await sql`insert into member_document_copy (org_id, task_id, path, content_hash, copied_at) values ('org-1', 'task-1', 'plan.md', 'hash', '2025-01-01T00:00:00.000Z')`.execute(
        db,
      );
      const before = new Date().toISOString();

      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

      const [copy] = await db
        .selectFrom("member_document_copy")
        .select(["copied_at", "last_opened_at"])
        .execute();
      expect(copy?.copied_at).toBe("2025-01-01T00:00:00.000Z");
      expect(copy?.last_opened_at >= before).toBe(true);
      expect(new Date(copy?.last_opened_at).toISOString()).toBe(
        copy?.last_opened_at,
      );
      const { rows } = await sql<{
        strict: number;
      }>`select strict from pragma_table_list where name = 'member_document_released'`.execute(
        db,
      );
      expect(rows).toEqual([{ strict: 1 }]);
    });

    it("creates the conversation uploads as a STRICT table, one per conversation of a member", async () => {
      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
      const insert = (id: string) =>
        sql`insert into conversation_upload (id, org_id, owner, conversation_id, session_id, task_id, file, copy_id, "offset", next_seq, tail_start, state, created_at, updated_at) values (${id}, 'org-1', 'me', 'conv-1', 's', 't', '/f', 'c', 0, 0, 0, 'following', 'a', 'b')`.execute(
          db,
        );

      const { rows } = await sql<{
        strict: number;
      }>`select strict from pragma_table_list where name = 'conversation_upload'`.execute(
        db,
      );
      await insert("u-1");

      expect(rows).toEqual([{ strict: 1 }]);
      await expect(insert("u-2")).rejects.toThrow(/UNIQUE/u);
    });

    it("creates the friction uploads as a STRICT table, one per member of an organisation", async () => {
      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
      const insert = (id: string) =>
        sql`insert into friction_upload (id, org_id, owner, "offset", created_at, updated_at) values (${id}, 'org-1', 'me', 0, 'a', 'b')`.execute(
          db,
        );

      const { rows } = await sql<{
        strict: number;
      }>`select strict from pragma_table_list where name = 'friction_upload'`.execute(
        db,
      );
      await insert("u-1");

      expect(rows).toEqual([{ strict: 1 }]);
      await expect(insert("u-2")).rejects.toThrow(/UNIQUE/u);
    });

    it("creates the last screens of sessions as a STRICT table, one per session, indexed by task", async () => {
      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
      const insert = (taskId: string) =>
        sql`insert into session_screen (session_id, task_id, screen, created_at, updated_at) values ('session-1', ${taskId}, 'screen', 'a', 'b')`.execute(
          db,
        );

      const { rows } = await sql<{
        strict: number;
      }>`select strict from pragma_table_list where name = 'session_screen'`.execute(
        db,
      );
      const { rows: indexes } = await sql<{
        name: string;
      }>`select name from pragma_index_list('session_screen') where origin = 'c'`.execute(
        db,
      );
      await insert("task-1");

      expect(rows).toEqual([{ strict: 1 }]);
      expect(indexes).toEqual([{ name: "session_screen_task_index" }]);
      await expect(insert("task-2")).rejects.toThrow(/UNIQUE/u);
    });

    it("creates the read marks of comment threads as a STRICT table, and marks every comment already there as read", async () => {
      const beforeTheMarks = Object.fromEntries(
        Object.entries(sqliteMigrations).filter(
          ([name]) => name <= "0042-pull-member-task-state",
        ),
      );
      await new DatabaseMigrator(db, beforeTheMarks).migrateToLatest();
      const comment = (table: string, id: string, threadId: string) =>
        sql`insert into ${sql.table(table)} (id, org_id, owner, thread_id, body, created_at, updated_at) values (${id}, 'org-1', 'me', ${threadId}, 'Why?', 'a', 'b')`.execute(
          db,
        );
      await comment("comment", "0190a3c2-0000-7000-8000-000000000001", "t-1");
      await comment(
        "member_comment",
        "0190a3c2-0000-7000-8000-000000000003",
        "t-1",
      );
      await comment("comment", "0190a3c2-0000-7000-8000-000000000002", "t-1");
      await comment(
        "member_comment",
        "0190a3c2-0000-7000-8000-000000000004",
        "t-2",
      );

      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

      const { rows } = await sql<{
        strict: number;
      }>`select strict from pragma_table_list where name = 'comment_read_mark'`.execute(
        db,
      );
      expect(rows).toEqual([{ strict: 1 }]);
      await expect(
        db
          .selectFrom("comment_read_mark")
          .select(["thread_id", "comment_id"])
          .orderBy("thread_id")
          .execute(),
      ).resolves.toEqual([
        {
          thread_id: "t-1",
          comment_id: "0190a3c2-0000-7000-8000-000000000003",
        },
        {
          thread_id: "t-2",
          comment_id: "0190a3c2-0000-7000-8000-000000000004",
        },
      ]);
    });

    it("creates the notified comments as a STRICT table, holding the comments of others already there that concern the user", async () => {
      const beforeTheNotified = Object.fromEntries(
        Object.entries(sqliteMigrations).filter(
          ([name]) => name <= "0071-create-sync-withdrawal",
        ),
      );
      await new DatabaseMigrator(db, beforeTheNotified).migrateToLatest();
      const comment = ({
        table = "member_comment",
        id,
        threadId,
        deletedAt = null,
      }: {
        table?: string;
        id: string;
        threadId: string;
        deletedAt?: string | null;
      }) =>
        sql`insert into ${sql.table(table)} (id, org_id, owner, thread_id, body, created_at, updated_at, deleted_at) values (${id}, 'org-1', 'someone', ${threadId}, 'Why?', 'a', 'b', ${deletedAt})`.execute(
          db,
        );
      const thread = (table: string, id: string, taskId: string) =>
        sql`insert into ${sql.table(table)} (id, org_id, owner, task_id, path, anchor_json, created_at, updated_at) values (${id}, 'org-1', 'someone', ${taskId}, 'plan.md', '{}', 'a', 'b')`.execute(
          db,
        );
      await sql`insert into task (id, org_id, owner, title, repo_name, position, created_at, updated_at) values ('my-task', 'org-1', 'me', 'Ship it', 'platform', 1, 'a', 'b')`.execute(
        db,
      );
      await thread("comment_thread", "my-thread", "their-task");
      await thread("member_comment_thread", "on-my-task", "my-task");
      await thread("member_comment_thread", "i-wrote-in", "their-task");
      await thread("member_comment_thread", "not-mine", "their-task");
      await comment({ table: "comment", id: "c-mine", threadId: "i-wrote-in" });
      await comment({ id: "c-1", threadId: "my-thread" });
      await comment({ id: "c-2", threadId: "on-my-task" });
      await comment({ id: "c-3", threadId: "i-wrote-in" });
      await comment({ id: "c-4", threadId: "not-mine" });
      await comment({ id: "c-5", threadId: "my-thread", deletedAt: "c" });

      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();

      const { rows } = await sql<{
        strict: number;
      }>`select strict from pragma_table_list where name = 'notified_comment'`.execute(
        db,
      );
      expect(rows).toEqual([{ strict: 1 }]);
      await expect(
        db
          .selectFrom("notified_comment")
          .selectAll()
          .orderBy("comment_id")
          .execute(),
      ).resolves.toEqual([
        { org_id: "org-1", comment_id: "c-1" },
        { org_id: "org-1", comment_id: "c-2" },
        { org_id: "org-1", comment_id: "c-3" },
      ]);
    });

    it("creates the task panels as a STRICT table, one per task, with no session named while on the task view", async () => {
      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
      const insert = (panel: string) =>
        sql`insert into task_panel (task_id, panel, last_session_id, saved_at, created_at, updated_at) values ('task-1', ${panel}, null, 12, 'a', 'b')`.execute(
          db,
        );

      const { rows } = await sql<{
        strict: number;
      }>`select strict from pragma_table_list where name = 'task_panel'`.execute(
        db,
      );
      const { rows: columns } = await sql<{
        name: string;
        notnull: number;
        pk: number;
      }>`select name, "notnull", pk from pragma_table_info('task_panel')`.execute(
        db,
      );
      await insert("panel");

      expect(rows).toEqual([{ strict: 1 }]);
      expect(columns).toEqual([
        { name: "task_id", notnull: 1, pk: 1 },
        { name: "panel", notnull: 1, pk: 0 },
        { name: "last_session_id", notnull: 0, pk: 0 },
        { name: "saved_at", notnull: 1, pk: 0 },
        { name: "created_at", notnull: 1, pk: 0 },
        { name: "updated_at", notnull: 1, pk: 0 },
      ]);
      await expect(insert("other")).rejects.toThrow(/UNIQUE/u);
    });

    it("creates the load history as STRICT tables keyed by time and group", async () => {
      await new DatabaseMigrator(db, sqliteMigrations).migrateToLatest();
      const tables = [
        "load_minute",
        "load_hour",
        "load_annotation",
        "load_upload",
      ];
      const columnsOf = async (table: string) =>
        (
          await sql<{
            name: string;
            type: string;
            notnull: number;
            pk: number;
          }>`select name, type, "notnull", pk from pragma_table_info(${table})`.execute(
            db,
          )
        ).rows;
      const insertMinute = () =>
        sql`insert into load_minute (minute, subject, subject_id, part, samples, cpu_median, cpu_peak, memory_median, memory_peak) values ('m', 'task', 't', 'all', 6, 1.5, 3.25, 10, 20)`.execute(
          db,
        );

      const { rows } = await sql<{
        name: string;
        strict: number;
      }>`select name, strict from pragma_table_list where name like 'load_%' order by name`.execute(
        db,
      );
      await insertMinute();

      expect(rows).toEqual(
        tables.toSorted().map((name) => ({ name, strict: 1 })),
      );
      expect(await columnsOf("load_minute")).toEqual([
        { name: "minute", type: "TEXT", notnull: 1, pk: 1 },
        { name: "subject", type: "TEXT", notnull: 1, pk: 2 },
        { name: "subject_id", type: "TEXT", notnull: 1, pk: 3 },
        { name: "part", type: "TEXT", notnull: 1, pk: 4 },
        { name: "samples", type: "INTEGER", notnull: 1, pk: 0 },
        { name: "cpu_median", type: "REAL", notnull: 1, pk: 0 },
        { name: "cpu_peak", type: "REAL", notnull: 1, pk: 0 },
        { name: "memory_median", type: "INTEGER", notnull: 1, pk: 0 },
        { name: "memory_peak", type: "INTEGER", notnull: 1, pk: 0 },
      ]);
      expect(
        (await columnsOf("load_hour")).map(({ name, pk }) => [name, pk]),
      ).toEqual([
        ["hour", 1],
        ["subject", 2],
        ["subject_id", 3],
        ["part", 4],
        ["minutes", 0],
        ["cpu_median", 0],
        ["cpu_peak", 0],
        ["memory_median", 0],
        ["memory_peak", 0],
      ]);
      expect(await columnsOf("load_annotation")).toEqual([
        { name: "id", type: "TEXT", notnull: 1, pk: 1 },
        { name: "at", type: "TEXT", notnull: 1, pk: 0 },
        { name: "task_id", type: "TEXT", notnull: 0, pk: 0 },
        { name: "kind", type: "TEXT", notnull: 1, pk: 0 },
        { name: "value", type: "TEXT", notnull: 1, pk: 0 },
      ]);
      expect(await columnsOf("load_upload")).toEqual([
        { name: "organisation_id", type: "TEXT", notnull: 1, pk: 1 },
        { name: "member_id", type: "TEXT", notnull: 1, pk: 2 },
        { name: "sent_through", type: "TEXT", notnull: 1, pk: 0 },
        { name: "sent_subject", type: "TEXT", notnull: 0, pk: 0 },
        { name: "sent_subject_id", type: "TEXT", notnull: 0, pk: 0 },
        { name: "sent_part", type: "TEXT", notnull: 0, pk: 0 },
      ]);
      await expect(insertMinute()).rejects.toThrow(/UNIQUE/u);
    });

    it("keeps the old table untouched when the rebuild fails halfway", async () => {
      await new DatabaseMigrator(db, {
        "0001-create-preference": createPreference,
      }).migrateToLatest();
      await sql`insert into preference (name, value, created_at, updated_at) values ('theme', 'x', 'a', 'b')`.execute(
        db,
      );

      await expect(
        new DatabaseMigrator(db, {
          ...sqliteMigrations,
          "0005-broken": failing,
        }).migrateToLatest(),
      ).rejects.toThrow(MigrationFailedError);

      await expect(userTables(db)).resolves.toEqual(["preference"]);
      await expect(bookkeeping(db)).resolves.toEqual([
        "0001-create-preference",
      ]);
      const { rows: strict } = await sql<{
        strict: number;
      }>`select strict from pragma_table_list where name = 'preference'`.execute(
        db,
      );
      expect(strict).toEqual([{ strict: 0 }]);
    });
  });

  describe("on a database a newer version wrote", () => {
    beforeEach(async () => {
      await new DatabaseMigrator(db, {
        "0001-first": createTable("first"),
        "0002-second": createTable("second"),
      }).migrateToLatest();
    });

    it("refuses to migrate and names the migrations it does not know", async () => {
      const migrator = new DatabaseMigrator(db, {
        "0001-first": createTable("first"),
        "0002-renamed": createTable("renamed"),
      });

      const error = await migrator.migrateToLatest().catch((caught) => caught);

      expect(error).toBeInstanceOf(DatabaseFromNewerVersionError);
      expect(error).toMatchObject({ unknownMigrations: ["0002-second"] });
      await expect(userTables(db)).resolves.toEqual(["first", "second"]);
      await expect(bookkeeping(db)).resolves.toEqual([
        "0001-first",
        "0002-second",
      ]);
    });

    it("refuses to report its state", async () => {
      await expect(
        new DatabaseMigrator(db, {
          "0001-first": createTable("first"),
        }).state(),
      ).rejects.toThrow(DatabaseFromNewerVersionError);
    });
  });
});
