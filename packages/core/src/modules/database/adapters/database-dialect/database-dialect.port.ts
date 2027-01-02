import type { SlowLaneService } from "@repo/core/modules/database/services/slow-lane/slow-lane.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { DatabaseKind } from "@repo/db/table-columns/table-columns";
import type { Dialect, Kysely } from "kysely";

export const DATABASE_DIALECT = Symbol("DATABASE_DIALECT");

export interface DatabaseBackupRequest {
  db: Kysely<unknown>;
  lastMigration: string;
  logger: LoggerPort;
}

export interface DatabaseDialectPort {
  readonly kind: DatabaseKind;
  createDialect(logger: LoggerPort, slowLane?: SlowLaneService): Dialect;
  backUpBeforeMigrating(request: DatabaseBackupRequest): Promise<string | null>;
  assertRoomToMigrate(): Promise<void>;
}
