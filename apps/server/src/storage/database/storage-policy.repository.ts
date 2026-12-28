import { Inject, Injectable } from "@nestjs/common";

import { namingMissingTable } from "~/libs/postgres/missing-table";
import type {
  SeededPolicies,
  ChangedPolicy,
  StoragePolicyRepositoryPort,
} from "~/storage/database/storage-policy.repository.port";
import { STORAGE_DB, type StorageDb } from "~/storage/database/storage.tables";
import type {
  StorageLimits,
  StoragePolicy,
} from "~/storage/domain/storage-policy";
import {
  STORED_KINDS,
  type StoredKindName,
} from "~/storage/domain/stored-kind";

interface PolicyRow {
  keep: boolean;
  max_age_days: number | null;
  max_bytes: string | null;
  revision: number;
  updated_by: string | null;
}

const COLUMNS = [
  "kind",
  "keep",
  "max_age_days",
  "max_bytes",
  "revision",
  "updated_by",
] as const;

function bytesOf({ maxBytes }: Pick<StorageLimits, "maxBytes">): string | null {
  return maxBytes === null ? null : String(maxBytes);
}

function toPolicy(kind: StoredKindName, row: PolicyRow): StoragePolicy {
  return {
    kind,
    keep: row.keep,
    maxAgeDays: row.max_age_days,
    maxBytes: row.max_bytes === null ? null : Number(row.max_bytes),
    revision: row.revision,
    confirmed: row.updated_by !== null,
  };
}

@Injectable()
export class StoragePolicyRepository implements StoragePolicyRepositoryPort {
  public constructor(@Inject(STORAGE_DB) private readonly db: StorageDb) {}

  public async seed({
    organizationId,
    policies,
    at,
  }: SeededPolicies): Promise<void> {
    await this.db
      .insertInto("storage_policy")
      .values(
        policies.map((policy) => ({
          org_id: organizationId,
          kind: policy.kind,
          keep: policy.keep,
          max_age_days: policy.maxAgeDays,
          max_bytes: bytesOf(policy),
          revision: policy.revision,
          updated_at: at,
          updated_by: null,
        })),
      )
      .onConflict((conflict) =>
        conflict.columns(["org_id", "kind"]).doNothing(),
      )
      .execute();
  }

  public async all(organizationId: string): Promise<StoragePolicy[]> {
    const rows = await this.db
      .selectFrom("storage_policy")
      .select(COLUMNS)
      .where("org_id", "=", organizationId)
      .execute();
    return STORED_KINDS.flatMap((kind) =>
      rows.filter((row) => row.kind === kind).map((row) => toPolicy(kind, row)),
    );
  }

  public async find(
    organizationId: string,
    kind: StoredKindName,
  ): Promise<StoragePolicy | null> {
    const row = await namingMissingTable(
      this.db
        .selectFrom("storage_policy")
        .select(COLUMNS)
        .where("org_id", "=", organizationId)
        .where("kind", "=", kind)
        .executeTakeFirst(),
    );
    return row === undefined ? null : toPolicy(kind, row);
  }

  public async set({
    organizationId,
    kind,
    limits,
    revision,
    memberId,
    at,
  }: ChangedPolicy): Promise<boolean> {
    const { numUpdatedRows } = await this.db
      .updateTable("storage_policy")
      .set({
        keep: limits.keep,
        max_age_days: limits.maxAgeDays,
        max_bytes: bytesOf(limits),
        revision: revision + 1,
        updated_at: at,
        updated_by: memberId,
      })
      .where("org_id", "=", organizationId)
      .where("kind", "=", kind)
      .where("revision", "=", revision)
      .executeTakeFirst();
    return numUpdatedRows > 0n;
  }
}
