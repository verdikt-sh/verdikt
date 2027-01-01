import type { OnApplicationShutdown } from "@nestjs/common";
import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";
import {
  ApartReadsClient,
  type DatabaseReader,
} from "@repo/core/modules/database/adapters/database-dialect/apart-reads.client";
import type {
  DatabaseDialectPort,
  ReadApart,
} from "@repo/core/modules/database/adapters/database-dialect/database-dialect.port";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { DatabaseKind } from "@repo/db/table-columns/table-columns";
import { Kysely } from "kysely";

export interface DatabaseConnection {
  db: Kysely<unknown>;
  kind: DatabaseKind;
  logger: LoggerPort;
  readApart: ReadApart | null;
  migrate: (() => Promise<string[]>) | null;
  pending: (() => Promise<string[]>) | null;
  giveRoomBack: () => boolean;
  durably: DatabaseDialectPort["durably"];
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

  public reader(): DatabaseReader {
    return new ApartReadsClient(
      this.forTables<unknown>(),
      this.connection.readApart,
    );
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

  public async giveRoomBack(): Promise<void> {
    while (this.closing === null && this.connection.giveRoomBack()) {
      await eventLoopTurn();
    }
  }

  public durably<Tables, Result>(
    work: (db: Kysely<Tables>) => Promise<Result>,
  ): Promise<Result> {
    return this.forTables<Tables>()
      .connection()
      .execute((held) => this.connection.durably(() => work(held)));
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
