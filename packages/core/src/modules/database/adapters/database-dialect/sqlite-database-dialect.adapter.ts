import {
  chmod,
  mkdir,
  open,
  readdir,
  rename,
  rm,
  stat,
  statfs,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { DatabaseDiskFullException } from "@repo/core/libs/exceptions/exception";
import {
  BetterSqliteClient,
  type OpenedSqlite,
} from "@repo/core/modules/database/adapters/database-dialect/better-sqlite.client";
import type {
  DatabaseBackupRequest,
  DatabaseDialectPort,
  ReadApart,
} from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import { pinnedBackups } from "@repo/core/modules/database/adapters/database-dialect/pinned-backups.client";
import { WorkerReadsClient } from "@repo/core/modules/database/adapters/database-dialect/worker-reads.client";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { DatabaseKind } from "@repo/db/table-columns/table-columns";
import { type Dialect, SqliteDialect, sql } from "kysely";

export interface SqliteDatabaseDialectOptions {
  filename: string;
  now?: () => Date;
  freeBytes?: (directory: string) => Promise<number>;
}

const IN_MEMORY = ":memory:";
const BACKUP_SUFFIX = ".bak";
const UNFINISHED_BACKUP_SUFFIX = `${BACKUP_SUFFIX}.tmp`;
const KEPT_BACKUPS = 3;
const PRIVATE_MODE = 0o600;
const DATABASE_FILE_SUFFIXES = ["", "-wal", "-shm"];
const MIGRATED_FILE_SUFFIXES = ["", "-wal"];
export const SQLITE_PRAGMAS = [
  "auto_vacuum = INCREMENTAL",
  "journal_mode = WAL",
  "synchronous = NORMAL",
  "foreign_keys = ON",
  "busy_timeout = 5000",
  "journal_size_limit = 33554432",
  "temp_store = MEMORY",
];
const DURABLE_PRAGMAS = ["synchronous = FULL", "fullfsync = ON"];
const USUAL_PRAGMAS = ["synchronous = NORMAL", "fullfsync = OFF"];
const ROOM_FACTOR = 2;
const INCREMENTAL = 2;
const PAGES_AT_ONCE = 512;
const PAGES_KEPT_FREE = 2048;

async function systemFreeBytes(directory: string): Promise<number> {
  const { bavail, bsize } = await statfs(directory);
  return bavail * bsize;
}

async function sizeOf(file: string): Promise<number> {
  try {
    return (await stat(file)).size;
  } catch (error) {
    if (error instanceof Error && Reflect.get(error, "code") === "ENOENT") {
      return 0;
    }
    throw error;
  }
}

export class SqliteDatabaseDialectAdapter implements DatabaseDialectPort {
  public readonly kind: DatabaseKind = "sqlite";
  public readonly readApart: ReadApart | null;

  private opened: OpenedSqlite | null = null;

  public constructor(
    private readonly options: SqliteDatabaseDialectOptions,
    private readonly client = new BetterSqliteClient(),
  ) {
    const reads = new WorkerReadsClient(this.options.filename);
    this.readApart = this.isOnDisk()
      ? (query, take) => reads.read(query, take)
      : null;
  }

  public createDialect(logger: LoggerPort): Dialect {
    return new SqliteDialect({
      database: async () => {
        const { filename } = this.options;
        if (this.isOnDisk()) {
          await mkdir(dirname(filename), { recursive: true });
          await (await open(filename, "a", PRIVATE_MODE)).close();
          for (const suffix of DATABASE_FILE_SUFFIXES) {
            await this.makePrivate(`${filename}${suffix}`, logger);
          }
          await this.removeUnfinishedBackups(logger);
        }
        this.opened = this.client.open(filename, SQLITE_PRAGMAS);
        return this.opened;
      },
    });
  }

  public async backUpBeforeMigrating(
    request: DatabaseBackupRequest,
  ): Promise<string | null> {
    if (!this.isOnDisk()) {
      return null;
    }
    const { filename } = this.options;
    const directory = dirname(filename);
    const prefix = `${basename(filename)}.`;
    const stamp = (this.options.now?.() ?? new Date())
      .toISOString()
      .replaceAll(/[:.]/g, "-");
    const target = join(
      directory,
      `${prefix}${stamp}.${request.lastMigration}${BACKUP_SUFFIX}`,
    );
    const unfinished = `${target}.tmp`;
    try {
      await (await open(unfinished, "wx", PRIVATE_MODE)).close();
      await sql`vacuum into ${unfinished}`.execute(request.db);
      await this.makePrivate(unfinished, request.logger);
      await rename(unfinished, target);
    } catch (error) {
      await this.removeUnfinishedBackups(request.logger);
      throw error;
    }
    const backups = (await readdir(directory))
      .filter((name) => name.startsWith(prefix) && name.endsWith(BACKUP_SUFFIX))
      .toSorted();
    const pinned = await pinnedBackups(request.db, request.logger);
    const stale =
      pinned === null
        ? []
        : backups.slice(0, -KEPT_BACKUPS).filter((name) => !pinned.has(name));
    for (const name of stale) {
      await rm(join(directory, name), { force: true });
    }

    return target;
  }

  public async assertRoomToMigrate(): Promise<void> {
    if (!this.isOnDisk()) {
      return;
    }
    const { filename } = this.options;
    let used = 0;
    for (const suffix of MIGRATED_FILE_SUFFIXES) {
      used += await sizeOf(`${filename}${suffix}`);
    }
    const neededBytes = ROOM_FACTOR * used;
    const freeBytes = await (this.options.freeBytes ?? systemFreeBytes)(
      dirname(filename),
    );
    if (freeBytes < neededBytes) {
      throw new DatabaseDiskFullException(
        `the disk holding the database has ${String(freeBytes)} bytes free, and migrating it safely needs ${String(neededBytes)}: nothing was changed`,
        { metadata: { freeBytes, neededBytes } },
      );
    }
  }

  public giveRoomBack(): boolean {
    const database = this.opened;
    if (
      database === null ||
      !this.isOnDisk() ||
      database.numberOf("auto_vacuum") !== INCREMENTAL
    ) {
      return false;
    }
    const before = database.numberOf("freelist_count");
    if (before <= PAGES_KEPT_FREE) {
      return false;
    }
    database.pragma(`incremental_vacuum(${String(PAGES_AT_ONCE)})`);
    const after = database.numberOf("freelist_count");
    return after < before && after > PAGES_KEPT_FREE;
  }

  public async durably<Result>(work: () => Promise<Result>): Promise<Result> {
    const database = this.isOnDisk() ? this.opened : null;
    DURABLE_PRAGMAS.forEach((pragma) => database?.pragma(pragma));
    try {
      return await work();
    } finally {
      USUAL_PRAGMAS.forEach((pragma) => database?.pragma(pragma));
    }
  }

  private isOnDisk(): boolean {
    const { filename } = this.options;
    return filename !== IN_MEMORY && filename !== "";
  }

  private async makePrivate(file: string, logger: LoggerPort): Promise<void> {
    try {
      await chmod(file, PRIVATE_MODE);
    } catch (error) {
      if (error instanceof Error && Reflect.get(error, "code") === "ENOENT") {
        return;
      }
      logger.warn("database file could not be made private", {
        file,
        error: String(error),
      });
    }
  }

  private async removeUnfinishedBackups(logger: LoggerPort): Promise<void> {
    const { filename } = this.options;
    const directory = dirname(filename);
    const prefix = `${basename(filename)}.`;
    try {
      for (const name of await readdir(directory)) {
        if (
          name.startsWith(prefix) &&
          name.includes(UNFINISHED_BACKUP_SUFFIX)
        ) {
          await rm(join(directory, name), { force: true });
        }
      }
    } catch (error) {
      logger.warn("unfinished database backup could not be removed", {
        directory,
        error: String(error),
      });
    }
  }
}
