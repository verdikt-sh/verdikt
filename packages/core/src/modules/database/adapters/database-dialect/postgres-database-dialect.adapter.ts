import type { DatabaseDialectPort } from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import { SlowLaneService } from "@repo/core/modules/database/services/slow-lane/slow-lane.service";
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

  public constructor(
    private readonly options: PostgresDatabaseDialectOptions,
  ) {}

  public createDialect(
    logger: LoggerPort,
    slowLane = new SlowLaneService(),
  ): Dialect {
    const pool = new Pool({
      connectionString: this.options.connectionString,
      max: this.options.maxConnections ?? 10,
    });
    pool.on("error", (error) => {
      logger.error("idle database connection failed", { err: error });
    });
    pool.on("connect", (client) => {
      client.on("error", (error) => {
        logger.warn("database connection lost", { err: error });
      });
    });

    return new PostgresDialect({
      pool: {
        options: pool.options,
        connect: () => slowLane.connect(() => pool.connect()),
        end: () => pool.end(),
      },
    });
  }

  public backUpBeforeMigrating(): Promise<string | null> {
    return Promise.resolve(null);
  }

  public assertRoomToMigrate(): Promise<void> {
    return Promise.resolve();
  }
}
