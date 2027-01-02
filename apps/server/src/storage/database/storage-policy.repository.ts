import { Inject, Injectable } from "@nestjs/common";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { z } from "zod";

import { namingMissingTable } from "~/libs/postgres/missing-table";
import type {
  ChangedPolicy,
  DuePolicy,
  PendingSize,
  PolicyVersion,
  PostponedPolicy,
  SeededPolicies,
  StoragePolicyRepositoryPort,
  UndonePolicy,
} from "~/storage/database/storage-policy.repository.port";
import { STORAGE_DB, type StorageDb } from "~/storage/database/storage.tables";
import type {
  PendingLimits,
  StorageLimits,
  StoragePolicy,
  WhenFull,
} from "~/storage/domain/storage-policy";
import {
  STORED_KINDS,
  type StoredKindName,
} from "~/storage/domain/stored-kind";

interface PolicyRow {
  keep: boolean;
  max_age_days: number | null;
  after_archive_days: number | null;
  max_bytes: string | null;
  when_full: string;
  revision: number;
  updated_by: string | null;
  pending_json: string | null;
  pending_at: Date | null;
}

const COLUMNS = [
  "kind",
  "keep",
  "max_age_days",
  "after_archive_days",
  "max_bytes",
  "when_full",
  "revision",
  "updated_by",
  "pending_json",
  "pending_at",
] as const;

const NOTHING_PENDING = {
  pending_json: null,
  pending_at: null,
  pending_by: null,
};

const PENDING = versionedJson(
  z.object({
    limits: z.object({
      keep: z.boolean(),
      maxAgeDays: z.number().int().nullable(),
      afterArchiveDays: z.number().int().nullable(),
      maxBytes: z.number().nullable(),
      whenFull: z.enum(["delete", "stop"]),
    }),
    bytes: z.number(),
    count: z.number(),
    revision: z.number().int(),
  }),
);

function toWhenFull(stored: string): WhenFull {
  return stored === "stop" ? "stop" : "delete";
}

function limitColumns(limits: StorageLimits) {
  return {
    keep: limits.keep,
    max_age_days: limits.maxAgeDays,
    after_archive_days: limits.afterArchiveDays,
    max_bytes: limits.maxBytes === null ? null : String(limits.maxBytes),
    when_full: limits.whenFull,
  };
}

function readPending({
  pending_json: json,
  revision,
}: Pick<PolicyRow, "pending_json" | "revision">) {
  const pending = json === null ? null : PENDING.parse(json);
  return pending?.revision === revision ? pending : null;
}

function toPending(row: PolicyRow): PendingLimits | null {
  const pending = readPending(row);
  if (pending === null || row.pending_at === null) {
    return null;
  }
  const { limits, bytes, count } = pending;
  return { limits, bytes, count, effectiveAt: row.pending_at };
}

function toPolicy(kind: StoredKindName, row: PolicyRow): StoragePolicy {
  return {
    kind,
    keep: row.keep,
    maxAgeDays: row.max_age_days,
    afterArchiveDays: row.after_archive_days,
    maxBytes: row.max_bytes === null ? null : Number(row.max_bytes),
    whenFull: toWhenFull(row.when_full),
    revision: row.revision,
    confirmed: row.updated_by !== null,
    pending: toPending(row),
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
          ...limitColumns(policy),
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
    limits,
    memberId,
    at,
    ...version
  }: ChangedPolicy): Promise<boolean> {
    const { numUpdatedRows } = await this.versioned(version)
      .set({
        ...limitColumns(limits),
        ...NOTHING_PENDING,
        revision: version.revision + 1,
        updated_at: at,
        updated_by: memberId,
      })
      .executeTakeFirst();
    return numUpdatedRows > 0n;
  }

  public async postpone({
    pending: { effectiveAt, ...pending },
    memberId,
    ...version
  }: PostponedPolicy): Promise<boolean> {
    const { numUpdatedRows } = await this.versioned(version)
      .set({
        pending_json: PENDING.stringify({
          ...pending,
          revision: version.revision + 1,
        }),
        pending_at: effectiveAt,
        pending_by: memberId,
        revision: version.revision + 1,
      })
      .executeTakeFirst();
    return numUpdatedRows > 0n;
  }

  public async resizePending({ size, ...version }: PendingSize): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      const row = await trx
        .selectFrom("storage_policy")
        .select("pending_json")
        .where("org_id", "=", version.organizationId)
        .where("kind", "=", version.kind)
        .where("revision", "=", version.revision)
        .forUpdate()
        .executeTakeFirst();
      const json = row?.pending_json ?? null;
      if (json !== null) {
        const { limits } = PENDING.parse(json);
        await trx
          .updateTable("storage_policy")
          .set({
            pending_json: PENDING.stringify({
              limits,
              bytes: size.bytes,
              count: size.count,
              revision: version.revision,
            }),
          })
          .where("org_id", "=", version.organizationId)
          .where("kind", "=", version.kind)
          .execute();
      }
    });
  }

  public async undo({
    organizationId,
    kind,
    revision,
  }: UndonePolicy): Promise<{ revision: number } | null> {
    const undone = await this.db
      .updateTable("storage_policy")
      .set((eb) => ({ ...NOTHING_PENDING, revision: eb("revision", "+", 1) }))
      .where("org_id", "=", organizationId)
      .where("kind", "=", kind)
      .where("pending_at", "is not", null)
      .$if(revision !== null, (query) => query.where("revision", "=", revision))
      .returning("revision")
      .executeTakeFirst();
    return undone ?? null;
  }

  public async applyDue({
    organizationId,
    kind,
    at,
  }: DuePolicy): Promise<boolean> {
    return this.db.transaction().execute(async (trx) => {
      const due = await trx
        .selectFrom("storage_policy")
        .select(["revision", "pending_json", "pending_by"])
        .where("org_id", "=", organizationId)
        .where("kind", "=", kind)
        .where("pending_at", "<=", at)
        .forUpdate()
        .executeTakeFirst();
      const pending = due === undefined ? null : readPending(due);
      if (due === undefined || pending === null) {
        return false;
      }
      await trx
        .updateTable("storage_policy")
        .set({
          ...limitColumns(pending.limits),
          ...NOTHING_PENDING,
          updated_at: at,
          updated_by: due.pending_by,
        })
        .where("org_id", "=", organizationId)
        .where("kind", "=", kind)
        .execute();
      return true;
    });
  }

  private versioned({ organizationId, kind, revision }: PolicyVersion) {
    return this.db
      .updateTable("storage_policy")
      .where("org_id", "=", organizationId)
      .where("kind", "=", kind)
      .where("revision", "=", revision);
  }
}
