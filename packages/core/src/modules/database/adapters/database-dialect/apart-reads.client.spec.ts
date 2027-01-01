import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { TestingModule } from "@nestjs/testing";
import type { DatabaseReader } from "@repo/core/modules/database/adapters/database-dialect/apart-reads.client";
import type { DatabaseDialectPort } from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/in-memory-database-dialect.adapter";
import { SqliteDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter";
import { DatabaseService } from "@repo/core/modules/database/database.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { type Kysely, sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const FEW = 5000;
const MANY = 100_000;

type BigDb = Kysely<{ big: { id: number; body: string } }>;

async function fill(db: BigDb, rows: number): Promise<void> {
  await sql`create table big (id integer primary key, body text) strict`.execute(
    db,
  );
  await sql`
    insert into big (id, body)
    with recursive n(i) as (select 1 union all select i + 1 from n where i < ${rows})
    select i, printf('%0200d', i) from n`.execute(db);
}

describe.each(["on disk", "in memory"])("DatabaseReader %s", (where) => {
  let folder: string;
  let module: TestingModule;
  let db: BigDb;
  let reader: DatabaseReader;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "verdikt-reader-"));
    const dialect: DatabaseDialectPort =
      where === "on disk"
        ? new SqliteDatabaseDialectAdapter({ filename: join(folder, "app.db") })
        : new InMemoryDatabaseDialectAdapter();
    ({ module } = await createCoreTestingModule({ dialect }));
    db = module.get(DatabaseService).forTables();
    reader = module.get(DatabaseService).reader();
  });

  afterEach(async () => {
    await module.close();
    await rm(folder, { recursive: true, force: true });
  });

  it("gives each table the pages of its rows and of its indexes", async () => {
    await fill(db, FEW);
    await sql`create index big_body on big (body)`.execute(db);
    await sql`create table small (id integer primary key) strict`.execute(db);

    const { fileBytes, tables } = await reader.sizes();

    expect(tables.get("big")).toBeGreaterThan(FEW * 200 * 2);
    expect(tables.get("small")).toBe(4096);
    expect(tables.has("big_body")).toBe(false);
    expect(fileBytes).toBeGreaterThanOrEqual(
      [...tables.values()].reduce((sum, bytes) => sum + bytes, 0),
    );
  });

  it("reads every row of a long query, with its parameters", async () => {
    await fill(db, FEW);
    const ids: number[] = [];

    await reader.readApart(
      db.selectFrom("big").select("id").where("id", ">", 10).compile(),
      ({ id }) => {
        ids.push(id);
      },
    );

    expect(ids).toHaveLength(FEW - 10);
  });

  it.runIf(where === "on disk")(
    "lets a write go through while a long query is read",
    async () => {
      await fill(db, MANY);
      let read = 0;
      const started = Promise.withResolvers<null>();

      const reading = reader.readApart(
        db.selectFrom("big").selectAll().compile(),
        () => {
          read += 1;
          started.resolve(null);
        },
      );
      await started.promise;
      await db
        .insertInto("big")
        .values({ id: MANY * 2, body: "" })
        .execute();
      const readWhenWritten = read;
      await reading;

      expect(read).toBe(MANY);
      expect(readWhenWritten).toBeLessThan(MANY);
    },
  );

  it.runIf(where === "on disk")(
    "leaves the host free while a single row takes long to compute",
    async () => {
      await fill(db, MANY);
      let isRead = false;
      const reading = reader.readApart(
        sql<{ total: number }>`
          select sum(length(one.body || other.id)) as total
          from big as one join big as other on other.id <= 40`.compile(db),
        () => {
          isRead = true;
        },
      );
      await new Promise((resolve) => setImmediate(resolve));

      expect(isRead).toBe(false);
      await reading;
      expect(isRead).toBe(true);
    },
  );

  it("fails the read when what takes a row fails, and nothing else", async () => {
    await fill(db, FEW);

    await expect(
      reader.readApart(db.selectFrom("big").select("id").compile(), () => {
        throw new Error("not a row of mine");
      }),
    ).rejects.toThrow("not a row of mine");
  });

  it("says why a query could not be read", async () => {
    await fill(db, 1);

    await expect(
      reader.readApart(sql`select * from missing`.compile(db), () => undefined),
    ).rejects.toThrow("no such table: missing");
  });
});
