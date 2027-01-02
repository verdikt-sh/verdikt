import { Inject, Injectable } from "@nestjs/common";

import type {
  ChangedLimit,
  StorageLimitRepositoryPort,
} from "~/storage/database/storage-limit.repository.port";
import { STORAGE_DB, type StorageDb } from "~/storage/database/storage.tables";
import {
  NO_STORAGE_LIMIT,
  type StorageLimit,
} from "~/storage/domain/storage-limit/storage-limit";

function bytesOf(stored: string | null): number | null {
  return stored === null ? null : Number(stored);
}

@Injectable()
export class StorageLimitRepository implements StorageLimitRepositoryPort {
  public constructor(@Inject(STORAGE_DB) private readonly db: StorageDb) {}

  public async find(organizationId: string): Promise<StorageLimit> {
    const row = await this.db
      .selectFrom("storage_limit")
      .selectAll()
      .where("org_id", "=", organizationId)
      .executeTakeFirst();
    if (row === undefined) {
      return NO_STORAGE_LIMIT;
    }
    const pendingBytes = bytesOf(row.pending_max_bytes);
    return {
      maxBytes: bytesOf(row.max_bytes),
      revision: row.revision,
      pending:
        pendingBytes === null || row.pending_at === null
          ? null
          : {
              maxBytes: pendingBytes,
              effectiveAt: row.pending_at,
            },
    };
  }

  public async save({
    organizationId,
    current,
    maxBytes,
    pending,
    memberId,
    at,
  }: ChangedLimit): Promise<boolean> {
    const saved = await this.db
      .insertInto("storage_limit")
      .values({
        org_id: organizationId,
        max_bytes: maxBytes === null ? null : String(maxBytes),
        revision: current.revision + 1,
        updated_at: at,
        updated_by: memberId,
        pending_max_bytes: pending === null ? null : String(pending.maxBytes),
        pending_at: pending?.effectiveAt ?? null,
      })
      .onConflict((conflict) =>
        conflict
          .column("org_id")
          .doUpdateSet((eb) => ({
            max_bytes: eb.ref("excluded.max_bytes"),
            revision: eb.ref("excluded.revision"),
            updated_at: eb.ref("excluded.updated_at"),
            updated_by: eb.ref("excluded.updated_by"),
            pending_max_bytes: eb.ref("excluded.pending_max_bytes"),
            pending_at: eb.ref("excluded.pending_at"),
          }))
          .where("storage_limit.revision", "=", current.revision),
      )
      .returning("revision")
      .executeTakeFirst();
    return saved !== undefined;
  }

  public async applyDue(organizationId: string, at: Date): Promise<boolean> {
    const { numUpdatedRows } = await this.db
      .updateTable("storage_limit")
      .set((eb) => ({
        max_bytes: eb.ref("pending_max_bytes"),
        pending_max_bytes: null,
        pending_at: null,
      }))
      .where("org_id", "=", organizationId)
      .where("pending_at", "<=", at)
      .executeTakeFirst();
    return numUpdatedRows > 0n;
  }
}
