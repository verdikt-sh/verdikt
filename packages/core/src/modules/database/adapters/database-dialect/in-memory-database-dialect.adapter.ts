import type { BetterSqliteClient } from "@repo/core/modules/database/adapters/database-dialect/better-sqlite.client";
import type { DatabaseDialectPort } from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import { SqliteDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { DatabaseKind } from "@repo/db/table-columns/table-columns";
import type { Dialect } from "kysely";

export class InMemoryDatabaseDialectAdapter implements DatabaseDialectPort {
  public readonly kind: DatabaseKind = "sqlite";
  public readonly readApart = null;

  readonly #sqlite: SqliteDatabaseDialectAdapter;

  public constructor(client?: BetterSqliteClient) {
    this.#sqlite = new SqliteDatabaseDialectAdapter(
      { filename: ":memory:" },
      client,
    );
  }

  public createDialect(logger: LoggerPort): Dialect {
    return this.#sqlite.createDialect(logger);
  }

  public backUpBeforeMigrating(): Promise<string | null> {
    return Promise.resolve(null);
  }

  public giveRoomBack(): boolean {
    return false;
  }

  public durably<Result>(work: () => Promise<Result>): Promise<Result> {
    return work();
  }

  public assertRoomToMigrate(): Promise<void> {
    return Promise.resolve();
  }
}
