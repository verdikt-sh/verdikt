import {
  SYNC_REFUSAL_CODES,
  type SyncRefusalCode,
} from "@repo/server-contract/errors";
import { sql } from "kysely";

import { lockContentInUse } from "~/sync/database/content-lock.repository";
import {
  forgetTaskLabels,
  saveLabelName,
  saveTaskLabels,
} from "~/sync/database/label-write.repository";
import {
  type PrunableUpsert,
  staysPruned,
  upsertPruned,
} from "~/sync/database/pruned-write";
import type {
  SyncedResolution,
  SyncedUpsert,
  SyncedWrite,
} from "~/sync/database/sync-row.mapper";
import type { SyncTransaction } from "~/sync/database/sync.tables";

export interface WriteToApply {
  organizationId: string;
  write: SyncedWrite;
  at: Date;
  keep: boolean;
  hasBlob(hash: string): Promise<boolean>;
}

export type Written =
  | { status: "written"; prunedHash: string | null }
  | { status: "refused"; code: SyncRefusalCode };

type DocumentUpsert = Extract<SyncedUpsert, { table: "document" }>;

type CommentUpsert = Extract<SyncedUpsert, { table: "comment" }>;

interface Standing {
  staysDeleted: boolean;
  prunedThrough: Date | null;
}

const UNNUMBERED = "0";

const PLAIN: Written = { status: "written", prunedHash: null };

export async function writeSynced(
  trx: SyncTransaction,
  { write, ...toApply }: WriteToApply,
): Promise<Written> {
  if (write.kind === "resolve") {
    return (await resolve(trx, write.resolution))
      ? PLAIN
      : { status: "refused", code: SYNC_REFUSAL_CODES.PARENT_NOT_FOUND };
  }
  if (write.kind === "label") {
    return (await saveTaskLabels(trx, write.labels))
      ? PLAIN
      : { status: "refused", code: SYNC_REFUSAL_CODES.PARENT_NOT_FOUND };
  }
  const { upsert } = write;
  if (upsert.table === "task") {
    const saved = await saveTask(trx, upsert);
    if (saved && upsert.fields.deleted_at !== null) {
      await forgetTaskLabels(trx, upsert.key.id);
    }
    return writtenIf(saved);
  }
  if (upsert.table === "label_name") {
    return writtenIf(await saveLabelName(trx, upsert));
  }
  if (upsert.table === "task_activity") {
    return writtenIf(await saveTaskActivity(trx, upsert));
  }
  if (upsert.table === "automation_copy") {
    return writtenIf(await saveAutomation(trx, upsert));
  }
  const { staysDeleted, prunedThrough } = await standingOf(trx, upsert);
  if (!toApply.keep || staysDeleted) {
    const pruned = upsertPruned(upsert, { now: toApply.at, prunedThrough });
    return writtenIf(
      await save(trx, pruned),
      upsert.table === "document" ? upsert.fields.content_hash : null,
    );
  }
  if (upsert.table === "document" && upsert.fields.deleted_at === null) {
    await lockContentInUse(trx, {
      organizationId: toApply.organizationId,
      hash: upsert.fields.content_hash,
    });
    if (!(await toApply.hasBlob(upsert.fields.content_hash))) {
      return { status: "refused", code: SYNC_REFUSAL_CODES.BLOB_NOT_FOUND };
    }
  }
  return writtenIf(await save(trx, upsert));
}

function writtenIf(
  isOwner: boolean,
  prunedHash: string | null = null,
): Written {
  return isOwner
    ? { status: "written", prunedHash }
    : { status: "refused", code: SYNC_REFUSAL_CODES.NOT_OWNER };
}

function standingOf(
  trx: SyncTransaction,
  upsert: PrunableUpsert,
): Promise<Standing> {
  switch (upsert.table) {
    case "document":
      return documentStanding(trx, upsert);
    case "comment":
      return commentStanding(trx, upsert);
    case "comment_thread":
      return threadStanding(trx, upsert.key.id);
    default:
      throw new TypeError("No standing for a row of an unknown table", {
        cause: upsert satisfies never,
      });
  }
}

async function documentStanding(
  trx: SyncTransaction,
  { key, fields }: DocumentUpsert,
): Promise<Standing> {
  const row = await trx
    .selectFrom("document")
    .select(["content_hash", "pruned_through"])
    .where("id", "=", key.id)
    .forUpdate()
    .executeTakeFirst();
  const prunedThrough = row?.pruned_through ?? null;
  return {
    prunedThrough,
    staysDeleted:
      row !== undefined &&
      staysPruned(
        { hash: fields.content_hash, updatedAt: fields.updated_at },
        { hash: row.content_hash, prunedThrough },
      ),
  };
}

async function threadStanding(
  trx: SyncTransaction,
  id: string,
): Promise<Standing> {
  const row = await trx
    .selectFrom("comment_thread")
    .select("pruned_through")
    .where("id", "=", id)
    .forUpdate()
    .executeTakeFirst();
  const prunedThrough = row?.pruned_through ?? null;
  return { prunedThrough, staysDeleted: prunedThrough !== null };
}

async function commentStanding(
  trx: SyncTransaction,
  { key, fields }: CommentUpsert,
): Promise<Standing> {
  const thread = await trx
    .selectFrom("comment_thread")
    .select("pruned_through")
    .where("id", "=", fields.thread_id)
    .forKeyShare()
    .executeTakeFirst();
  const row = await trx
    .selectFrom("comment")
    .select("pruned_through")
    .where("id", "=", key.id)
    .forUpdate()
    .executeTakeFirst();
  const prunedThrough = row?.pruned_through ?? null;
  return {
    prunedThrough,
    staysDeleted:
      prunedThrough !== null || (thread?.pruned_through ?? null) !== null,
  };
}

async function resolve(
  trx: SyncTransaction,
  { key, resolution }: SyncedResolution,
): Promise<boolean> {
  const resolved = await trx
    .updateTable("comment_thread")
    .set({
      ...resolution,
      updated_at: sql<Date>`case when pruned_through is null
        then ${resolution.updated_at}::timestamptz
        else greatest(updated_at, ${resolution.updated_at}::timestamptz + interval '1 millisecond')
      end`,
    })
    .where("id", "=", key.id)
    .where("org_id", "=", key.org_id)
    .where((eb) =>
      eb.or([
        eb("deleted_at", "is", null),
        eb("pruned_through", "is not", null),
      ]),
    )
    .where((eb) =>
      eb.or([
        eb("owner", "=", key.owner),
        eb("visibility", "=", "organization"),
      ]),
    )
    .returning("id")
    .execute();
  return resolved.length > 0;
}

async function saveTask(
  trx: SyncTransaction,
  { key, fields }: Extract<SyncedUpsert, { table: "task" }>,
): Promise<boolean> {
  const saved = await trx
    .insertInto("task")
    .values({ ...key, ...fields, sync_seq: UNNUMBERED })
    .onConflict((conflict) =>
      conflict
        .column("id")
        .doUpdateSet(fields)
        .whereRef("task.owner", "=", "excluded.owner")
        .whereRef("task.org_id", "=", "excluded.org_id"),
    )
    .returning("id")
    .execute();
  return saved.length > 0;
}

async function saveTaskActivity(
  trx: SyncTransaction,
  { key, fields }: Extract<SyncedUpsert, { table: "task_activity" }>,
): Promise<boolean> {
  const saved = await trx
    .insertInto("task_activity")
    .values({ ...key, ...fields, sync_seq: UNNUMBERED })
    .onConflict((conflict) =>
      conflict
        .column("id")
        .doUpdateSet(fields)
        .whereRef("task_activity.owner", "=", "excluded.owner")
        .whereRef("task_activity.org_id", "=", "excluded.org_id"),
    )
    .returning("id")
    .execute();
  return saved.length > 0;
}

async function saveAutomation(
  trx: SyncTransaction,
  { key, fields }: Extract<SyncedUpsert, { table: "automation_copy" }>,
): Promise<boolean> {
  const saved = await trx
    .insertInto("automation_copy")
    .values({ ...key, ...fields, sync_seq: UNNUMBERED })
    .onConflict((conflict) =>
      conflict
        .column("id")
        .doUpdateSet((update) => {
          const ofLastTakeOver = <
            Column extends "device_id" | "enabled" | "take_overs",
          >(
            column: Column,
          ) =>
            update
              .case()
              .when(
                "excluded.take_overs",
                ">=",
                update.ref("automation_copy.take_overs"),
              )
              .then(update.ref(`excluded.${column}`))
              .else(update.ref(`automation_copy.${column}`))
              .end();
          return {
            ...fields,
            agent: sql<
              string | null
            >`coalesce(excluded.agent, automation_copy.agent)`,
            device_id: ofLastTakeOver("device_id"),
            enabled: ofLastTakeOver("enabled"),
            take_overs: ofLastTakeOver("take_overs"),
          };
        })
        .whereRef("automation_copy.owner", "=", "excluded.owner")
        .whereRef("automation_copy.org_id", "=", "excluded.org_id"),
    )
    .returning("id")
    .execute();
  return saved.length > 0;
}

async function save(
  trx: SyncTransaction,
  upsert: PrunableUpsert,
): Promise<boolean> {
  const saved = await savePrunable(trx, upsert);
  return saved.length > 0;
}

function savePrunable(
  trx: SyncTransaction,
  upsert: PrunableUpsert,
): Promise<{ id: string }[]> {
  switch (upsert.table) {
    case "document": {
      const fields = { pruned_through: null, ...upsert.fields };
      return trx
        .insertInto("document")
        .values({ ...upsert.key, ...fields, sync_seq: UNNUMBERED })
        .onConflict((conflict) =>
          conflict
            .column("id")
            .doUpdateSet(fields)
            .whereRef("document.owner", "=", "excluded.owner")
            .whereRef("document.org_id", "=", "excluded.org_id"),
        )
        .returning("id")
        .execute();
    }
    case "comment_thread": {
      const fields = { pruned_through: null, ...upsert.fields };
      return trx
        .insertInto("comment_thread")
        .values({ ...upsert.key, ...fields, sync_seq: UNNUMBERED })
        .onConflict((conflict) =>
          conflict
            .column("id")
            .doUpdateSet(fields)
            .whereRef("comment_thread.owner", "=", "excluded.owner")
            .whereRef("comment_thread.org_id", "=", "excluded.org_id"),
        )
        .returning("id")
        .execute();
    }
    case "comment": {
      const fields = { pruned_through: null, ...upsert.fields };
      const { written_with } = fields;
      return trx
        .insertInto("comment")
        .values({ ...upsert.key, ...fields, sync_seq: UNNUMBERED })
        .onConflict((conflict) =>
          conflict
            .column("id")
            .doUpdateSet({
              ...fields,
              written_with: sql<
                string | null
              >`coalesce(${written_with}::text, case when comment.body = excluded.body then comment.written_with end)`,
            })
            .whereRef("comment.owner", "=", "excluded.owner")
            .whereRef("comment.org_id", "=", "excluded.org_id"),
        )
        .returning("id")
        .execute();
    }
    default:
      throw new TypeError("No save for a row of an unknown table", {
        cause: upsert satisfies never,
      });
  }
}
