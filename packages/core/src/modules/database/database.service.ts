import type { OnApplicationShutdown } from "@nestjs/common";
import type { SlowLaneService } from "@repo/core/modules/database/services/slow-lane/slow-lane.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { DatabaseKind } from "@repo/db/table-columns/table-columns";
import { Kysely } from "kysely";

export interface DatabaseConnection {
  db: Kysely<unknown>;
  kind: DatabaseKind;
  logger: LoggerPort;
  slowLane: SlowLaneService;
  migrate: (() => Promise<string[]>) | null;
  pending: (() => Promise<string[]>) | null;
}

function isConnection<Tables>(db: unknown): db is Kysely<Tables> {
  return db instanceof Kysely;
}

export class DatabaseService implements OnApplicationShutdown {
  private closing: Promise<void> | null = null;

  private migrating: Promise<string[]> | null = null;

  private migrated: boolean;

  public constructor(private readonly connection: DatabaseConnection) {
    this.migrated = connection.migrate === null;
  }

  public get kind(): DatabaseKind {
    return this.connection.kind;
  }

  public forTables<Tables>(): Kysely<Tables> {
    const { db } = this.connection;
    if (!isConnection<Tables>(db)) {
      throw new TypeError("the database connection is not a Kysely instance");
    }
    return db;
  }

  public inSlowLane<Result>(
    signal: AbortSignal | null,
    work: () => Promise<Result>,
  ): Promise<Result> {
    return this.connection.slowLane.run(signal, work);
  }

  public migrate(): Promise<string[]> {
    this.migrating ??= this.runMigrations();
    return this.migrating;
  }

  public isMigrated(): boolean {
    return this.migrated;
  }

  public async pendingMigrations(): Promise<string[]> {
    const { pending } = this.connection;
    if (this.migrated || pending === null) {
      return [];
    }
    return pending();
  }

  public close(): Promise<void> {
    this.closing ??= this.destroy();
    return this.closing;
  }

  public async onApplicationShutdown(): Promise<void> {
    await this.close();
  }

  private async runMigrations(): Promise<string[]> {
    const { migrate } = this.connection;
    if (migrate === null) {
      return [];
    }
    try {
      const applied = await migrate();
      this.migrated = true;
      return applied;
    } catch (error) {
      this.migrating = null;
      throw error;
    }
  }

  private async destroy(): Promise<void> {
    await this.connection.db.destroy();
    this.connection.logger.info("database connections closed");
  }
}
