import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { SyncWriter } from "@repo/core/libs/sync/sync-outbox";
import type { UnsentWriteAggregate } from "@repo/core/modules/sync/domain/unsent-write/unsent-write.aggregate";
import type { SyncedName } from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";

export const UNSENT_WRITE_REPOSITORY = Symbol("UNSENT_WRITE_REPOSITORY");

export interface UnsentRows {
  name: SyncedName;
  ids: readonly string[];
}

export interface UnsentWriteRepositoryPort extends RepositoryPort<UnsentWriteAggregate> {
  findOf(writer: SyncWriter): Promise<UnsentWriteAggregate[]>;
  findOfName(
    writer: SyncWriter,
    name: SyncedName,
  ): Promise<UnsentWriteAggregate[]>;
  findRows(
    writer: SyncWriter,
    rows: UnsentRows,
  ): Promise<UnsentWriteAggregate[]>;
  deleteAll(unsent: readonly UnsentWriteAggregate[]): Promise<void>;
  forget(orgId: string): Promise<void>;
}
