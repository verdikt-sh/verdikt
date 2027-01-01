import type { DatabaseDialectPort } from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { DatabaseKind } from "@repo/db/table-columns/table-columns";
import { type Dialect, PostgresDialect } from "kysely";
import { Pool } from "pg";

export interface PostgresDatabaseDialectOptions {
  connectionString: string;
  maxConnections?: number;
}

export class PostgresDatabaseDialectAdapter implements DatabaseDialectPort {
  public readonly kind: DatabaseKind = "postgres";
  public readonly readApart = null;

  public constructor(
    private readonly options: PostgresDatabaseDialectOptions,
  ) {}

  public createDialect(logger: LoggerPort): Dialect {
    const pool = new Pool({
      connectionString: this.options.connectionString,
      max: this.options.maxConnections ?? 10,
    });
    pool.on("error", (error) => {
      logger.error("idle database connection failed", { err: error });
    });

    return new PostgresDialect({ pool });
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
