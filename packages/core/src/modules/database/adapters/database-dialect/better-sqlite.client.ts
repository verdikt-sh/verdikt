import { DatabaseDiskFullException } from "@repo/core/libs/exceptions/exception";
import Database from "better-sqlite3";
import type { SqliteDatabase, SqliteStatement } from "kysely";

const DISK_FULL = "SQLITE_FULL";

function diskFullOr(error: unknown): unknown {
  if (error instanceof Error && Reflect.get(error, "code") === DISK_FULL) {
    return new DatabaseDiskFullException(
      "the disk holding the database is full",
      { cause: error },
    );
  }
  return error;
}

function guarded<Result>(run: () => Result): Result {
  try {
    return run();
  } catch (error) {
    throw diskFullOr(error);
  }
}

class DiskFullStatement implements SqliteStatement {
  public constructor(private readonly statement: SqliteStatement) {}

  public get reader(): boolean {
    return this.statement.reader;
  }

  public all(parameters: readonly unknown[]): unknown[] {
    return guarded(() => this.statement.all(parameters));
  }

  public run(parameters: readonly unknown[]): {
    changes: number | bigint;
    lastInsertRowid: number | bigint;
  } {
    return guarded(() => this.statement.run(parameters));
  }

  public *iterate(parameters: readonly unknown[]): IterableIterator<unknown> {
    try {
      yield* this.statement.iterate(parameters);
    } catch (error) {
      throw diskFullOr(error);
    }
  }
}

export interface OpenedSqlite extends SqliteDatabase {
  numberOf(pragma: string): number;
  pragma(pragma: string): void;
}

class DiskFullDatabase implements OpenedSqlite {
  public constructor(private readonly database: Database.Database) {}

  public numberOf(pragma: string): number {
    return Number(
      guarded(() => this.database.pragma(pragma, { simple: true })),
    );
  }

  public pragma(pragma: string): void {
    guarded(() => this.database.pragma(pragma));
  }

  public close(): void {
    this.database.close();
  }

  public prepare(text: string): SqliteStatement {
    return new DiskFullStatement(guarded(() => this.database.prepare(text)));
  }
}

export class BetterSqliteClient {
  public open(
    source: string | Buffer,
    pragmas: readonly string[],
  ): OpenedSqlite {
    const database = new Database(source);
    for (const pragma of pragmas) {
      database.pragma(pragma);
    }
    return new DiskFullDatabase(database);
  }
}
