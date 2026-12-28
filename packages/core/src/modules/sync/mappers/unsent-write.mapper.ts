import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import {
  overtakenIdOf,
  unsentIdOf,
  UnsentWriteAggregate,
} from "@repo/core/modules/sync/domain/unsent-write/unsent-write.aggregate";
import { UNSENT_REASONS } from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";
import type { SyncUnsentWriteTable } from "@repo/db/sqlite/tables/sync-unsent-write.table";
import { SYNC_MUTATION_NAMES } from "@repo/server-contract/sync.contract";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

const NAME = z.enum(SYNC_MUTATION_NAMES);

const REASON = z.enum(UNSENT_REASONS).catch("not-understood");

const OVERTAKEN_ARGS = versionedJson(
  z.looseObject({ id: z.string(), updatedAt: z.string() }),
);

export class UnsentWriteMapper implements PersistenceMapper<
  UnsentWriteAggregate,
  SyncUnsentWriteTable
> {
  public toDomain(row: Selectable<SyncUnsentWriteTable>): UnsentWriteAggregate {
    const key = {
      orgId: row.org_id,
      name: NAME.parse(row.name),
      rowId: row.row_id,
    };
    return new UnsentWriteAggregate({
      id: row.overtaken ? overtakenIdOf(key) : unsentIdOf(key),
      props: {
        ...key,
        owner: row.owner,
        revision: row.revision,
        rowUpdatedAt: row.row_updated_at,
        reason: REASON.parse(row.reason),
        attempts: row.attempts,
        firstFailedAt: row.first_failed_at,
        nextAttemptAt: row.next_attempt_at,
        shown: row.shown,
        overtaken:
          row.overtaken_args_json === null
            ? null
            : OVERTAKEN_ARGS.parse(row.overtaken_args_json),
      },
      createdAt: row.first_failed_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(
    unsent: UnsentWriteAggregate,
  ): Insertable<SyncUnsentWriteTable> {
    return {
      org_id: unsent.orgId,
      name: unsent.name,
      row_id: unsent.rowId,
      owner: unsent.owner,
      revision: unsent.revision,
      row_updated_at: unsent.rowUpdatedAt,
      reason: unsent.reason,
      attempts: unsent.attempts,
      first_failed_at: unsent.firstFailedAt,
      next_attempt_at: unsent.nextAttemptAt,
      shown: unsent.shown,
      overtaken: unsent.overtaken !== null,
      overtaken_args_json:
        unsent.overtaken === null
          ? null
          : OVERTAKEN_ARGS.stringify(unsent.overtaken),
      updated_at: unsent.updatedAt,
    };
  }
}
