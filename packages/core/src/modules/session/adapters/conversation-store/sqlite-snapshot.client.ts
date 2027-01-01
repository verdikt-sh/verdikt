import { copyFile, open, rename, rm } from "node:fs/promises";

import {
  exists,
  regularFile,
  type Source,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-files.client";
import { asideSuffix } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.constants";
import Database from "better-sqlite3";

const COMPACTED_BYTES = 64 * 1024 * 1024;

const LOG = "-wal";

export const COMPANIONS = [LOG, "-shm", "-journal"] as const;

const CHANGE_COUNTER_AT = 24;

const SCHEMA_COOKIE_AT = 40;

const VERSION_VALID_FOR_AT = 92;

export async function databaseSource(file: string): Promise<Source | null> {
  const [found, log] = await Promise.all([
    regularFile(file),
    regularFile(`${file}${LOG}`),
  ]);
  if (found === null) {
    return null;
  }
  return {
    size: found.size + (log?.size ?? 0),
    mtimeMs: Math.max(
      found.mtimeMs,
      log === null || log.size === 0 ? 0 : log.mtimeMs,
    ),
  };
}

async function isAtRest(file: string): Promise<boolean> {
  const [log, journal] = await Promise.all([
    regularFile(`${file}${LOG}`),
    regularFile(`${file}-journal`),
  ]);
  return (log?.size ?? 0) === 0 && (journal?.size ?? 0) === 0;
}

async function copiedAtRest(file: string, to: string): Promise<boolean> {
  const before = await regularFile(file);
  if (before === null || !(await isAtRest(file))) {
    return false;
  }
  await copyFile(file, to);
  const after = await regularFile(file);
  return (
    after?.size === before.size &&
    after.mtimeMs === before.mtimeMs &&
    (await isAtRest(file))
  );
}

async function backedUp(file: string, to: string): Promise<void> {
  await rm(to, { force: true });
  const live = new Database(file, { readonly: true, fileMustExist: true });
  try {
    await live.backup(to);
  } finally {
    live.close();
  }
}

async function withoutCounters(file: string): Promise<void> {
  const handle = await open(file, "r+");
  try {
    for (const at of [
      CHANGE_COUNTER_AT,
      SCHEMA_COOKIE_AT,
      VERSION_VALID_FOR_AT,
    ]) {
      await handle.write(Buffer.from([0, 0, 0, 1]), 0, 4, at);
    }
  } finally {
    await handle.close();
  }
}

export async function snapshotTo(file: string, to: string): Promise<number> {
  if (!(await copiedAtRest(file, to))) {
    await backedUp(file, to);
  }
  const size = (await regularFile(to))?.size ?? 0;
  if (size <= COMPACTED_BYTES) {
    const copy = new Database(to, { fileMustExist: true });
    try {
      copy.exec("VACUUM");
    } finally {
      copy.close();
    }
    await withoutCounters(to);
  }
  for (const companion of COMPANIONS) {
    await rm(`${to}${companion}`, { force: true });
  }
  return (await regularFile(to))?.size ?? 0;
}

function bytesOf(value: unknown): Uint8Array | null {
  if (typeof value === "string") {
    return Buffer.from(value, "utf8");
  }
  return value instanceof Uint8Array ? value : null;
}

const DISK_TROUBLES = [
  "SQLITE_BUSY",
  "SQLITE_CANTOPEN",
  "SQLITE_FULL",
  "SQLITE_IOERR",
  "SQLITE_NOMEM",
];

export function isUnreadable(error: unknown): boolean {
  return (
    error instanceof Database.SqliteError &&
    !DISK_TROUBLES.some((trouble) => error.code.startsWith(trouble))
  );
}

export function* searchedValuesIn(file: string): Generator<Uint8Array | null> {
  try {
    yield* valuesIn(file);
  } catch (error) {
    if (!isUnreadable(error)) {
      throw error;
    }
    yield null;
  }
}

export function* valuesIn(file: string): Generator<Uint8Array> {
  const database = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const tables = database
      .prepare<[], { name: string; type: string; sql: string | null }>(
        "SELECT name, type, sql FROM sqlite_master",
      )
      .all();
    for (const { name, type, sql } of tables) {
      yield Buffer.from(sql ?? "", "utf8");
      if (type !== "table") {
        continue;
      }
      const rows = database
        .prepare<[], unknown[]>(`SELECT * FROM "${name.replaceAll('"', '""')}"`)
        .raw()
        .iterate();
      for (const row of rows) {
        for (const value of row) {
          const bytes = bytesOf(value);
          if (bytes !== null) {
            yield bytes;
          }
        }
      }
    }
  } finally {
    database.close();
  }
}

export function isCompacted(bytes: number): boolean {
  return bytes <= COMPACTED_BYTES;
}

export async function setCompanionsAside(file: string): Promise<void> {
  const suffix = asideSuffix();
  for (const companion of COMPANIONS) {
    const stale = `${file}${companion}`;
    if (await exists(stale)) {
      await rename(stale, `${stale}${suffix}`);
    }
  }
}
