import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { DatabaseKind } from "@repo/db/table-columns/table-columns";
import type { CompiledQuery, Dialect, Kysely } from "kysely";

export const DATABASE_DIALECT = Symbol("DATABASE_DIALECT");

export interface DatabaseBackupRequest {
  db: Kysely<unknown>;
  lastMigration: string;
  logger: LoggerPort;
}

export type ReadApart = <Row>(
  query: CompiledQuery<Row>,
  take: (row: Row) => void,
) => Promise<void>;

export interface DatabaseDialectPort {
  readonly kind: DatabaseKind;
  readonly readApart: ReadApart | null;
  createDialect(logger: LoggerPort): Dialect;
  backUpBeforeMigrating(request: DatabaseBackupRequest): Promise<string | null>;
  assertRoomToMigrate(): Promise<void>;
  giveRoomBack(): boolean;
  durably<Result>(work: () => Promise<Result>): Promise<Result>;
}
