import { setImmediate } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";

import type { INestApplicationContext } from "@nestjs/common";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { exhaustiveRunOf } from "@repo/core/test-utils/oracle-exhaustive-suite";
import {
  FAKE_GIT,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { wholeDatabaseOf } from "@repo/core/test-utils/whole-database";
import { type Kysely, sql } from "kysely";

type Row = Readonly<Record<string, unknown>>;

type Rows = ReadonlyMap<string, readonly Row[]>;

export type Reset = () => Promise<void>;

const QUIET_TURNS = 5;

const ATTEMPTS = 10;

const READS_BEFORE_GIVING_UP = 200;

const MIGRATION_TABLES = /^(?:kysely_|sqlite_)/u;

async function tablesOf(db: Kysely<unknown>): Promise<string[]> {
  const { rows } = await sql<{ name: string }>`
    select name from sqlite_master where type = 'table' order by name
  `.execute(db);
  return rows
    .map(({ name }) => name)
    .filter((name) => !MIGRATION_TABLES.test(name));
}

async function rowsOf(
  db: Kysely<unknown>,
  tables: readonly string[],
): Promise<Rows> {
  const held = tables.map(
    (table) => sql`
      select ${sql.lit(table)} as name
      where exists (select 1 from ${sql.table(table)})
    `,
  );
  const { rows: written } = await sql<{ name: string }>`
    ${sql.join(held, sql` union all `)}
  `.execute(db);
  const found = new Map<string, readonly Row[]>();
  for (const { name } of written) {
    const { rows } = await sql<Row>`select * from ${sql.table(name)}`.execute(
      db,
    );
    found.set(name, rows);
  }
  return found;
}

async function insert(
  db: Kysely<unknown>,
  { table, row }: { table: string; row: Row },
): Promise<void> {
  const columns = Object.keys(row).map((column) => sql.ref(column));
  const values = Object.values(row).map((value) => sql`${value}`);
  await sql`
    insert into ${sql.table(table)} (${sql.join(columns)})
    values (${sql.join(values)})
  `.execute(db);
}

async function rowsAtRest(
  db: Kysely<unknown>,
  tables: readonly string[],
): Promise<Rows> {
  let before = await rowsOf(db, tables);
  for (let read = 0; read < READS_BEFORE_GIVING_UP; read += 1) {
    for (let turn = 0; turn < QUIET_TURNS; turn += 1) await setImmediate();
    const now = await rowsOf(db, tables);
    if (isDeepStrictEqual(now, before)) return now;
    before = now;
  }
  throw new Error("the bed never stops writing");
}

async function putBack(
  db: Kysely<unknown>,
  { tables, kept, now }: { tables: readonly string[]; kept: Rows; now: Rows },
): Promise<void> {
  const changed = tables.filter(
    (table) => !isDeepStrictEqual(now.get(table), kept.get(table)),
  );
  await sql`pragma foreign_keys = off`.execute(db);
  try {
    for (const table of changed) {
      await sql`delete from ${sql.table(table)}`.execute(db);
      for (const row of kept.get(table) ?? []) await insert(db, { table, row });
    }
  } finally {
    await sql`pragma foreign_keys = on`.execute(db);
  }
}

export async function rowsOfEveryTable(
  app: INestApplicationContext,
): Promise<Rows> {
  const db = wholeDatabaseOf(app);
  return rowsAtRest(db, await tablesOf(db));
}

export async function databaseResetOf(
  app: INestApplicationContext,
): Promise<Reset> {
  const db = wholeDatabaseOf(app);
  const tables = await tablesOf(db);
  const kept = await rowsAtRest(db, tables);
  return async () => {
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      const now = await rowsAtRest(db, tables);
      if (isDeepStrictEqual(now, kept)) return;
      await putBack(db, { tables, kept, now });
    }
    throw new Error("the reset left rows in the database");
  };
}

export async function resetWhenExhaustive(
  take: () => Promise<Reset>,
): Promise<Reset> {
  return exhaustiveRunOf(process.env) === null
    ? () => Promise.resolve()
    : take();
}

type ResetBed = Pick<TaskCreationBed, "module" | "git" | "disk">;

type Repository = Parameters<TaskCreationBed["git"]["branches"]>[0];

async function dropWorktrees(
  { git }: ResetBed,
  repository: Repository,
): Promise<void> {
  for (const { path, main } of (await git.worktrees(repository)) ?? []) {
    if (main) continue;
    const place = { ...repository, path };
    await git.unlockWorktree(place);
    await git.removeWorktree({ ...place, force: true });
  }
}

export async function taskBedResetOf(bed: ResetBed): Promise<Reset> {
  const { module, git, disk } = bed;
  const resetDatabase = await databaseResetOf(module);
  const repositories = (await module.get(RepoService).known()).map(
    ({ root }) => ({ git: FAKE_GIT, root }),
  );
  const branches = new Map<string, readonly string[]>();
  for (const repository of repositories) {
    branches.set(repository.root, await git.branches(repository));
  }
  return async () => {
    await resetDatabase();
    for (const repository of repositories) {
      const { root } = repository;
      await dropWorktrees(bed, repository);
      for (const branch of await git.branches(repository)) {
        if (!branches.get(root)?.includes(branch)) git.dropBranch(root, branch);
      }
    }
    disk.dropFolder(disk.worktreesFolder());
  };
}
