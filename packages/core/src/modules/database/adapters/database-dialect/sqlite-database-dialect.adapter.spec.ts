import {
  chmodSync,
  closeSync,
  mkdtempSync,
  openSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DatabaseDiskFullException } from "@repo/core/libs/exceptions/exception";
import { SqliteDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import Database from "better-sqlite3";
import { Kysely, sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, chmod: vi.fn(actual.chmod) };
});

const directories: string[] = [];
const databases: Kysely<unknown>[] = [];
const PAGE_SIZE = 4096;
const logger = new FakeLoggerAdapter();

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "verdikt-db-"));
  directories.push(directory);
  return directory;
}

function connect(
  adapter: SqliteDatabaseDialectAdapter,
  log: FakeLoggerAdapter = logger,
): Kysely<unknown> {
  const database = new Kysely<unknown>({ dialect: adapter.createDialect(log) });
  databases.push(database);
  return database;
}

function open(filename: string): Kysely<unknown> {
  return connect(new SqliteDatabaseDialectAdapter({ filename }));
}

async function close(database: Kysely<unknown>): Promise<void> {
  databases.splice(databases.indexOf(database), 1);
  await database.destroy();
}

async function pragma(
  database: Kysely<unknown>,
  name: string,
): Promise<unknown> {
  const { rows } = await sql
    .raw<Record<string, unknown>>(`pragma ${name}`)
    .execute(database);
  return Object.values(rows[0] ?? {})[0];
}

function backupOn(filename: string, day: string): SqliteDatabaseDialectAdapter {
  return new SqliteDatabaseDialectAdapter({
    filename,
    now: () => new Date(`2026-11-${day}T00:00:00.000Z`),
  });
}

function backUp({
  database,
  filename,
  day,
}: {
  database: Kysely<unknown>;
  filename: string;
  day: string;
}): Promise<string | null> {
  return backupOn(filename, day).backUpBeforeMigrating({
    db: database,
    lastMigration: `00${day}-note`,
    logger,
  });
}

function namesIn(directory: string): string[] {
  return readdirSync(directory).toSorted();
}

function modeOf(path: string): number {
  return statSync(path).mode % 0o1000;
}

async function fillNotes(database: Kysely<unknown>): Promise<void> {
  await sql`create table note (id integer primary key, body text)`.execute(
    database,
  );
  await sql`
    with recursive counter(n) as (
      select 1 union all select n + 1 from counter where n < 2000
    )
    insert into note (body) select printf('%.2000c', 'x') from counter
  `.execute(database);
}

function damagePagesOf(filename: string): void {
  const file = openSync(filename, "r+");
  const garbage = Buffer.alloc(PAGE_SIZE * 400, 0x5a);
  writeSync(file, garbage, 0, garbage.length, PAGE_SIZE * 20);
  closeSync(file);
}

afterEach(async () => {
  for (const database of databases.splice(0)) {
    await database.destroy();
  }
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("SqliteDatabaseDialectAdapter", () => {
  it("creates the folder of its file and opens it in WAL mode", async () => {
    const database = open(join(temporaryDirectory(), "nested", "app.db"));

    expect(await pragma(database, "journal_mode")).toBe("wal");
  });

  describe("opening a file", () => {
    it("sets every pragma at each opening", async () => {
      const filename = join(temporaryDirectory(), "app.db");
      await close(open(filename));

      const reopened = open(filename);

      expect({
        journal_mode: await pragma(reopened, "journal_mode"),
        synchronous: await pragma(reopened, "synchronous"),
        foreign_keys: await pragma(reopened, "foreign_keys"),
        busy_timeout: await pragma(reopened, "busy_timeout"),
        journal_size_limit: await pragma(reopened, "journal_size_limit"),
        temp_store: await pragma(reopened, "temp_store"),
        wal_autocheckpoint: await pragma(reopened, "wal_autocheckpoint"),
      }).toEqual({
        journal_mode: "wal",
        synchronous: 1,
        foreign_keys: 1,
        busy_timeout: 5000,
        journal_size_limit: 33_554_432,
        temp_store: 2,
        wal_autocheckpoint: 1000,
      });
    });

    it("waits for the disk only while it is asked to", async () => {
      const adapter = new SqliteDatabaseDialectAdapter({
        filename: join(temporaryDirectory(), "app.db"),
      });
      const database = connect(adapter);
      const usual = await pragma(database, "synchronous");

      const asked = await adapter.durably(() =>
        pragma(database, "synchronous"),
      );
      await expect(
        adapter.durably(() => Promise.reject(new Error("full"))),
      ).rejects.toThrow("full");

      expect([usual, asked, await pragma(database, "synchronous")]).toEqual([
        1, 2, 1,
      ]);
    });

    it("keeps a new file in incremental auto_vacuum after migrating and reopening", async () => {
      const filename = join(temporaryDirectory(), "app.db");
      const database = open(filename);
      await new DatabaseMigrator(database, {
        "0001-note": {
          up: async (db) => {
            await sql`create table note (id text primary key)`.execute(db);
          },
        },
      }).migrateToLatest();
      await close(database);

      const raw = new Database(filename, { readonly: true });
      const onDisk = raw.pragma("auto_vacuum", { simple: true });
      raw.close();

      expect(onDisk).toBe(2);
      expect(await pragma(open(filename), "auto_vacuum")).toBe(2);
    });

    it("gives deleted space back to the disk through incremental_vacuum", async () => {
      const filename = join(temporaryDirectory(), "app.db");
      const database = open(filename);
      await fillNotes(database);
      await sql`pragma wal_checkpoint(truncate)`.execute(database);
      const full = statSync(filename).size;
      await sql`delete from note`.execute(database);
      await sql`pragma wal_checkpoint(truncate)`.execute(database);
      const afterDelete = statSync(filename).size;
      await close(database);

      const raw = new Database(filename);
      raw.pragma("incremental_vacuum");
      raw.close();

      expect(afterDelete).toBe(full);
      expect(statSync(filename).size).toBeLessThan(full / 10);
    });

    it("gives room back a slice at a time, and stops where little is left free", async () => {
      const filename = join(temporaryDirectory(), "app.db");
      const adapter = new SqliteDatabaseDialectAdapter({ filename });
      expect(adapter.giveRoomBack()).toBe(false);
      const database = connect(adapter);
      await fillNotes(database);
      for (let copies = 0; copies < 3; copies += 1) {
        await sql`insert into note (body) select body from note`.execute(
          database,
        );
      }
      await sql`delete from note`.execute(database);
      const free = Number(await pragma(database, "freelist_count"));

      let slices = 0;
      while (adapter.giveRoomBack()) {
        slices += 1;
      }

      const left = Number(await pragma(database, "freelist_count"));
      expect(slices).toBeGreaterThan(1);
      expect(left).toBeLessThanOrEqual(2048);
      expect(free - left).toBeGreaterThan(slices * 500);
    });

    it("opens a file created without auto_vacuum and leaves it in mode 0", async () => {
      const filename = join(temporaryDirectory(), "app.db");
      const existing = new Database(filename);
      existing.exec("create table note (id text primary key)");
      existing.prepare("insert into note (id) values ('n1')").run();
      existing.close();

      const database = open(filename);

      expect(await pragma(database, "auto_vacuum")).toBe(0);
      const { rows } = await sql`select id from note`.execute(database);
      expect(rows).toEqual([{ id: "n1" }]);
      await close(database);
      const raw = new Database(filename, { readonly: true });
      expect(raw.pragma("auto_vacuum", { simple: true })).toBe(0);
      raw.close();
    });

    it("creates the file and its -wal and -shm private", async () => {
      const filename = join(temporaryDirectory(), "app.db");
      const previous = process.umask(0o022);
      try {
        const database = open(filename);
        await sql`create table note (id text primary key)`.execute(database);

        expect(modeOf(filename)).toBe(0o600);
        expect(modeOf(`${filename}-wal`)).toBe(0o600);
        expect(modeOf(`${filename}-shm`)).toBe(0o600);
      } finally {
        process.umask(previous);
      }
    });

    it("repairs an existing file and its -wal and -shm left at 644", async () => {
      const filename = join(temporaryDirectory(), "app.db");
      const other = new Database(filename);
      other.pragma("journal_mode = WAL");
      other.exec("create table note (id text primary key)");
      for (const file of [filename, `${filename}-wal`, `${filename}-shm`]) {
        chmodSync(file, 0o644);
      }

      const database = open(filename);
      await sql`select 1`.execute(database);

      expect(modeOf(filename)).toBe(0o600);
      expect(modeOf(`${filename}-wal`)).toBe(0o600);
      expect(modeOf(`${filename}-shm`)).toBe(0o600);
      other.close();
    });

    it("still opens the file when its rights cannot be changed, and says so", async () => {
      const filename = join(temporaryDirectory(), "app.db");
      const log = new FakeLoggerAdapter();
      vi.mocked(chmod).mockRejectedValueOnce(
        new Error("EPERM: operation not permitted"),
      );

      const database = connect(
        new SqliteDatabaseDialectAdapter({ filename }),
        log,
      );

      expect(await pragma(database, "journal_mode")).toBe("wal");
      expect(log.entries).toEqual([
        {
          level: "warn",
          message: "database file could not be made private",
          fields: {
            file: filename,
            error: "Error: EPERM: operation not permitted",
          },
        },
      ]);
    });

    it("removes what a crash left of a backup, for its file only", async () => {
      const directory = temporaryDirectory();
      const filename = join(directory, "app.db");
      const leftover = "app.db.2026-11-01T00-00-00-000Z.0001-note.bak.tmp";
      const other = "other.db.2026-11-01T00-00-00-000Z.0001-note.bak.tmp";
      for (const name of [leftover, `${leftover}-journal`, other]) {
        writeFileSync(join(directory, name), "half a backup");
      }

      await sql`select 1`.execute(open(filename));

      expect(
        namesIn(directory).filter((name) => name.includes(".tmp")),
      ).toEqual([other]);
    });
  });

  describe("backing up before migrating", () => {
    it("copies the file next to it, named after its time and last migration", async () => {
      const directory = temporaryDirectory();
      const filename = join(directory, "app.db");
      const database = open(filename);
      await sql`create table note (id text primary key)`.execute(database);
      await sql`insert into note (id) values ('n1')`.execute(database);

      const backup = await new SqliteDatabaseDialectAdapter({
        filename,
        now: () => new Date("2026-11-03T15:40:22.123Z"),
      }).backUpBeforeMigrating({
        db: database,
        lastMigration: "0001-note",
        logger,
      });

      expect(backup).toBe(
        join(directory, "app.db.2026-11-03T15-40-22-123Z.0001-note.bak"),
      );
      const copy = new Database(backup ?? "", { readonly: true });
      expect(copy.prepare("select id from note").all()).toEqual([{ id: "n1" }]);
      copy.close();
    });

    it("writes the backup private, even as the first query on its connection", async () => {
      const filename = join(temporaryDirectory(), "app.db");
      const previous = process.umask(0o022);
      try {
        const backup = await backUp({
          database: open(filename),
          filename,
          day: "01",
        });

        expect(modeOf(backup ?? "")).toBe(0o600);
      } finally {
        process.umask(previous);
      }
    });

    it("never exposes the copy while it is written, and says when its rights cannot be changed", async () => {
      const filename = join(temporaryDirectory(), "app.db");
      const database = open(filename);
      await sql`select 1`.execute(database);
      const log = new FakeLoggerAdapter();
      const previous = process.umask(0o022);
      vi.mocked(chmod).mockRejectedValueOnce(
        new Error("EPERM: operation not permitted"),
      );
      try {
        const backup = await backupOn(filename, "01").backUpBeforeMigrating({
          db: database,
          lastMigration: "0001-note",
          logger: log,
        });

        expect(modeOf(backup ?? "")).toBe(0o600);
        expect(log.messages("warn")).toEqual([
          "database file could not be made private",
        ]);
      } finally {
        process.umask(previous);
      }
    });

    it.each([
      {
        what: "those the user pins, and removes the others",
        value:
          '{"v":1,"value":{"pinned":[{"kind":"backups","id":"app.db.2026-11-01T00-00-00-000Z.0001-note.bak"},{"kind":"logs","id":"app.db.2026-11-02T00-00-00-000Z.0002-note.bak"}]}}',
        days: ["01", "03", "04", "05"],
      },
      {
        what: "all of them while the choices of the user cannot be read",
        value: '{"v":9,"value":"unknown"}',
        days: ["01", "02", "03", "04", "05"],
      },
      {
        what: "all of them when the choices are damaged",
        value: "{ not json",
        days: ["01", "02", "03", "04", "05"],
      },
      {
        what: "the three latest when no backup is pinned",
        value: '{"v":1,"value":{"pinned":[]}}',
        days: ["03", "04", "05"],
      },
    ])("keeps $what", async ({ value, days }) => {
      const directory = temporaryDirectory();
      const filename = join(directory, "app.db");
      const database = open(filename);
      await sql`create table preference (name text primary key, value text)`.execute(
        database,
      );
      await sql`insert into preference values ('deviceStorage', ${value})`.execute(
        database,
      );

      for (const day of ["01", "02", "03", "04", "05"]) {
        await backUp({ database, filename, day });
      }

      expect(
        namesIn(directory).filter((name) => name.endsWith(".bak")),
      ).toEqual(
        days.map(
          (day) => `app.db.2026-11-${day}T00-00-00-000Z.00${day}-note.bak`,
        ),
      );
    });

    it("keeps only the three most recent backups of its file", async () => {
      const directory = temporaryDirectory();
      const filename = join(directory, "app.db");
      const database = open(filename);
      const otherFilename = join(directory, "other.db");
      const other = open(otherFilename);
      await sql`create table note (id text primary key)`.execute(database);
      await sql`create table note (id text primary key)`.execute(other);
      await backUp({ database: other, filename: otherFilename, day: "01" });

      for (const day of ["01", "02", "03", "04", "05"]) {
        await backUp({ database, filename, day });
      }

      expect(
        namesIn(directory).filter((name) => name.endsWith(".bak")),
      ).toEqual([
        "app.db.2026-11-03T00-00-00-000Z.0003-note.bak",
        "app.db.2026-11-04T00-00-00-000Z.0004-note.bak",
        "app.db.2026-11-05T00-00-00-000Z.0005-note.bak",
        "other.db.2026-11-01T00-00-00-000Z.0001-note.bak",
      ]);
    });

    it("leaves nothing behind and keeps every good backup when the copy fails", async () => {
      const directory = temporaryDirectory();
      const filename = join(directory, "app.db");
      const healthy = open(filename);
      await fillNotes(healthy);
      for (const day of ["01", "02", "03"]) {
        await backUp({ database: healthy, filename, day });
      }
      await close(healthy);
      const before = namesIn(directory);
      damagePagesOf(filename);
      const damaged = open(filename);

      await expect(
        backUp({ database: damaged, filename, day: "04" }),
      ).rejects.toThrow(/malformed|corrupt/);

      expect(
        namesIn(directory).filter((name) => name.includes(".bak")),
      ).toEqual(before.filter((name) => name.includes(".bak")));
    });

    it("does not count what a crash left as a backup", async () => {
      const directory = temporaryDirectory();
      const filename = join(directory, "app.db");
      const database = open(filename);
      await sql`select 1`.execute(database);
      await backUp({ database, filename, day: "01" });
      await backUp({ database, filename, day: "02" });
      writeFileSync(
        join(directory, "app.db.2026-11-09T00-00-00-000Z.0009-note.bak.tmp"),
        "half a backup",
      );

      await backUp({ database, filename, day: "03" });

      expect(
        namesIn(directory).filter((name) => name.endsWith(".bak")),
      ).toEqual([
        "app.db.2026-11-01T00-00-00-000Z.0001-note.bak",
        "app.db.2026-11-02T00-00-00-000Z.0002-note.bak",
        "app.db.2026-11-03T00-00-00-000Z.0003-note.bak",
      ]);
    });

    it("backs up nothing for an in-memory database", async () => {
      const adapter = new SqliteDatabaseDialectAdapter({
        filename: ":memory:",
      });

      await expect(
        adapter.backUpBeforeMigrating({
          db: connect(adapter),
          lastMigration: "0001-note",
          logger,
        }),
      ).resolves.toBeNull();
    });
  });
});

function roomy(
  filename: string,
  freeBytes: number,
): SqliteDatabaseDialectAdapter {
  return new SqliteDatabaseDialectAdapter({
    filename,
    freeBytes: () => Promise.resolve(freeBytes),
  });
}

async function writtenFile(): Promise<{ filename: string; size: number }> {
  const filename = join(temporaryDirectory(), "app.db");
  const database = open(filename);
  await fillNotes(database);
  const size = statSync(filename).size + statSync(`${filename}-wal`).size;
  return { filename, size };
}

describe("SqliteDatabaseDialectAdapter and a full disk", () => {
  it("lets a migration run when the disk has twice the file and its WAL free", async () => {
    const { filename, size } = await writtenFile();

    await expect(
      roomy(filename, 2 * size).assertRoomToMigrate(),
    ).resolves.toBeUndefined();
  });

  it("refuses a migration when the disk has less than twice the file and its WAL free", async () => {
    const { filename, size } = await writtenFile();

    const error = await roomy(filename, 2 * size - 1)
      .assertRoomToMigrate()
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(DatabaseDiskFullException);
    expect(error).toMatchObject({
      metadata: { freeBytes: 2 * size - 1, neededBytes: 2 * size },
    });
  });

  it("asks nothing of the disk for an in-memory database", async () => {
    const freeBytes = vi.fn(() => Promise.resolve(0));

    await new SqliteDatabaseDialectAdapter({
      filename: ":memory:",
      freeBytes,
    }).assertRoomToMigrate();

    expect(freeBytes).not.toHaveBeenCalled();
  });

  it("reads the room the real disk has", async () => {
    const filename = join(temporaryDirectory(), "app.db");
    await sql`select 1`.execute(open(filename));

    await expect(
      new SqliteDatabaseDialectAdapter({ filename }).assertRoomToMigrate(),
    ).resolves.toBeUndefined();
  });

  it("turns SQLite's disk-full error into the code the page can show", async () => {
    const database = open(join(temporaryDirectory(), "app.db"));
    await sql`create table note (body text)`.execute(database);
    const pages = await pragma(database, "page_count");
    await sql.raw(`pragma max_page_count = ${String(pages)}`).execute(database);

    const error =
      await sql`insert into note (body) values (${"x".repeat(PAGE_SIZE * 4)})`
        .execute(database)
        .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(DatabaseDiskFullException);
    expect(error).toMatchObject({
      code: "DATABASE.DISK_FULL",
      cause: expect.objectContaining({ code: "SQLITE_FULL" }),
    });
  });

  it("leaves an error raised while rows stream as it is", async () => {
    const database = open(join(temporaryDirectory(), "app.db"));
    const rows = database
      .selectNoFrom(sql<string>`json_extract('not json', '$')`.as("value"))
      .stream();

    const reading = (async () => {
      for await (const row of rows) {
        expect(row).toBeUndefined();
      }
    })();

    await expect(reading).rejects.toThrow(/malformed JSON/);
  });

  it("leaves every other SQLite error as it is", async () => {
    const database = open(join(temporaryDirectory(), "app.db"));

    await expect(sql`select * from missing`.execute(database)).rejects.toThrow(
      /no such table: missing/,
    );
  });
});

describe("SqliteDatabaseDialectAdapter on an unnamed database", () => {
  const startedIn = process.cwd();
  let workingDirectory: string;

  beforeEach(() => {
    workingDirectory = temporaryDirectory();
    process.chdir(workingDirectory);
  });

  afterEach(() => {
    process.chdir(startedIn);
  });

  it("backs up nothing for the empty file name, which is a temporary database", async () => {
    const adapter = new SqliteDatabaseDialectAdapter({ filename: "" });
    const db = connect(adapter);

    await expect(
      adapter.backUpBeforeMigrating({ db, lastMigration: "0001-note", logger }),
    ).resolves.toBeNull();
    expect(readdirSync(workingDirectory)).toEqual([]);
  });

  it("leaves no file named after an in-memory database", async () => {
    const db = open(":memory:");

    await sql`select 1`.execute(db);

    expect(readdirSync(workingDirectory)).toEqual([]);
  });
});
