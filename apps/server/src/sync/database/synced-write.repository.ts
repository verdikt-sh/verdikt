import {
  SYNC_REFUSAL_CODES,
  type SyncRefusalCode,
} from "@repo/server-contract/errors";
import { sql } from "kysely";

import { lockContentsWritten } from "~/sync/database/content-lock.repository";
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
import {
  type DocumentBefore,
  givenUpBy,
  recordReplaced,
} from "~/sync/database/replaced-write.repository";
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
  document: DocumentBefore | null;
}

interface PrunableToSave {
  upsert: PrunableUpsert;
  organizationId: string;
  before: DocumentBefore | null;
  isPruned: boolean;
  at: Date;
}

interface TaskToSave {
  upsert: Extract<SyncedUpsert, { table: "task" }>;
  at: Date;
}

interface DocumentToLock extends Pick<
  PrunableToSave,
  "organizationId" | "before" | "isPruned"
> {
  upsert: DocumentUpsert;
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
    const saved = await saveTask(trx, { upsert, at: toApply.at });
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
  const standing = await standingOf(trx, upsert);
  const isPruned = !toApply.keep || standing.staysDeleted;
  if (upsert.table === "document") {
    await lockContentsOf(trx, {
      ...toApply,
      upsert,
      before: standing.document,
      isPruned,
    });
  }
  if (isPruned) {
    const pruned = upsertPruned(upsert, {
      now: toApply.at,
      prunedThrough: standing.prunedThrough,
    });
    return writtenIf(
      await saveAndRecord(trx, {
        ...toApply,
        upsert: pruned,
        before: standing.document,
        isPruned,
      }),
      upsert.table === "document" ? upsert.fields.content_hash : null,
    );
  }
  if (
    upsert.table === "document" &&
    upsert.fields.deleted_at === null &&
    !(await toApply.hasBlob(upsert.fields.content_hash))
  ) {
    return { status: "refused", code: SYNC_REFUSAL_CODES.BLOB_NOT_FOUND };
  }
  return writtenIf(
    await saveAndRecord(trx, {
      ...toApply,
      upsert,
      before: standing.document,
      isPruned,
    }),
  );
}

async function lockContentsOf(
  trx: SyncTransaction,
  { upsert, organizationId, before, isPruned }: DocumentToLock,
): Promise<void> {
  const { content_hash: hash, deleted_at: deletedAt } = upsert.fields;
  const isLive = !isPruned && deletedAt === null;
  await lockContentsWritten(trx, {
    organizationId,
    inUse: isLive ? hash : null,
    givenUp: givenUpBy({ before, hash, isLive, isPruned })?.hash ?? null,
  });
}

async function saveAndRecord(
  trx: SyncTransaction,
  { upsert, organizationId, before, isPruned, at }: PrunableToSave,
): Promise<boolean> {
  const isSaved = await save(trx, upsert);
  if (isSaved && upsert.table === "document") {
    await recordReplaced(trx, {
      organizationId,
      before,
      hash: upsert.fields.content_hash,
      isLive: upsert.fields.deleted_at === null,
      isPruned,
      at,
    });
  }
  return isSaved;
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
    .select([
      "content_hash",
      "size",
      "owner",
      "task_id",
      "deleted_at",
      "pruned_through",
    ])
    .where("id", "=", key.id)
    .forUpdate()
    .executeTakeFirst();
  const prunedThrough = row?.pruned_through ?? null;
  return {
    prunedThrough,
    document:
      row === undefined
        ? null
        : {
            hash: row.content_hash,
            size: row.size,
            owner: row.owner,
            taskId: row.task_id,
            isLive: row.deleted_at === null,
          },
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
  return {
    prunedThrough,
    document: null,
    staysDeleted: prunedThrough !== null,
  };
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
    document: null,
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
  { upsert: { key, fields }, at }: TaskToSave,
): Promise<boolean> {
  const seenAt = fields.archived_at === null ? null : at;
  const saved = await trx
    .insertInto("task")
    .values({
      ...key,
      ...fields,
      sync_seq: UNNUMBERED,
      archive_seen_at: seenAt,
    })
    .onConflict((conflict) =>
      conflict
        .column("id")
        .doUpdateSet((update) => ({
          ...fields,
          archive_seen_at: update
            .case()
            .when("excluded.archived_at", "=", update.ref("task.archived_at"))
            .then(
              update.fn.coalesce(
                "task.archive_seen_at",
                "excluded.archive_seen_at",
              ),
            )
            .else(update.ref("excluded.archive_seen_at"))
            .end(),
        }))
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
