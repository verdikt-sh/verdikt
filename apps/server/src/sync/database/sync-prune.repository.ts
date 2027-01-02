import { Inject, Injectable } from "@nestjs/common";
import { type RawBuilder, sql, type SqlBool } from "kysely";

import { lockTasks, ofArchivedTask } from "~/libs/postgres/archived-tasks";
import { leaving } from "~/libs/postgres/leaving-rows.repository";
import { isPruneGranted } from "~/libs/postgres/prune-grant";
import { notifyReached, takeSequence } from "~/libs/postgres/sync-sequence";
import { textArray } from "~/libs/postgres/text-array";
import type { StoredSize } from "~/storage/storage.service";
import {
  isContentNamed,
  isNamedByLiveDocument,
  isNamedByReplacedDocument,
  lockContentToErase,
} from "~/sync/database/content-lock.repository";
import type {
  OrganizationDeletion,
  OrganizationPrune,
  StoredContent,
  SyncPruneRepositoryPort,
} from "~/sync/database/sync-prune.repository.port";
import { PRUNED_ANCHOR } from "~/sync/database/sync-row.mapper";
import {
  SYNC_DB,
  type SyncDb,
  type SyncTransaction,
} from "~/sync/database/sync.tables";

type PrunedTable = "document" | "comment_thread" | "comment";

type Rows = RawBuilder<{ id: string }>;

interface Pick {
  table: "document" | "comment_thread";
  from: Rows;
  limit: number;
}

interface Tombstones {
  table: PrunedTable;
  ids: readonly string[];
  now: Date;
  after: number;
}

interface Batch {
  prune: OrganizationPrune;
  documents: readonly string[];
  comments: readonly string[];
  threads: readonly string[];
}

interface SizeRow {
  bytes: string | null;
  count: string | null;
}

const NOTHING_PRUNED: StoredSize = { bytes: 0, count: 0 };

const DOCUMENTS_PER_BATCH = 500;
const THREADS_PER_BATCH = 100;

const EMPTIED: Record<PrunedTable, RawBuilder<unknown>> = {
  document: sql``,
  comment_thread: sql`, anchor_json = ${PRUNED_ANCHOR}`,
  comment: sql`, body = '', written_with = null`,
};

const LEAVING_COLUMNS = {
  date: sql`dated`,
  newerBytes: sql`newer_bytes`,
  archived: sql<SqlBool>`archived`,
};

function leavingDocuments(prune: OrganizationPrune): Rows {
  const live = sql`org_id = ${prune.organizationId} and deleted_at is null`;
  const archived = ofArchivedTask(sql`task_id`, prune.limits.archivedBefore);
  return sql`
    select id, dated from (
      select document.id, document.updated_at as dated, newer_bytes,
        ${archived} as archived
      from document left join (
        select content_hash, sum(size) over (
          order by newest desc, content_hash desc rows unbounded preceding
        ) as newer_bytes
        from (
          select content_hash, max(updated_at) as newest, max(size) as size
          from document where ${live} and not ${archived}
          group by content_hash
        ) contents
      ) ranked on ranked.content_hash = document.content_hash
      where ${live}
    ) sized
    where ${leaving({ ...prune, ...LEAVING_COLUMNS })}`;
}

function leavingThreads(prune: OrganizationPrune): Rows {
  return sql`
    select id, dated, bytes, comments from (
      select id, dated, bytes, comments, archived,
        sum(bytes) filter (where not archived) over (
          order by dated desc, id desc rows unbounded preceding
        ) as newer_bytes
      from (
        select
          comment_thread.id,
          ${ofArchivedTask(
            sql`comment_thread.task_id`,
            prune.limits.archivedBefore,
          )} as archived,
          coalesce(held.last_at, comment_thread.created_at) as dated,
          coalesce(held.bytes, 0) + case
            when comment_thread.deleted_at is null
            then pg_column_size(comment_thread.*) else 0
          end as bytes,
          held.comments
        from comment_thread cross join lateral (
          select
            max(created_at) as last_at,
            sum(pg_column_size(comment.*)) as bytes,
            count(*) as comments
          from comment
          where thread_id = comment_thread.id and deleted_at is null
        ) held
        where org_id = ${prune.organizationId}
          and (comment_thread.deleted_at is null or held.comments > 0)
      ) threads
    ) sized
    where ${leaving({ ...prune, ...LEAVING_COLUMNS })}`;
}

const OF_ROW = {
  organizationId: sql.ref("document.org_id"),
  hash: sql.ref("document.content_hash"),
};

@Injectable()
export class SyncPruneRepository implements SyncPruneRepositoryPort {
  public constructor(@Inject(SYNC_DB) private readonly db: SyncDb) {}

  public sizeOfLeavingDocuments(prune: OrganizationPrune): Promise<StoredSize> {
    return this.sizeOf(sql`
      with leaving as materialized (${leavingDocuments(prune)})
      select
        (select count(*) from leaving) as count,
        (select sum(size) from (
          select max(size) as size from document
          where org_id = ${prune.organizationId} and deleted_at is null
          group by content_hash
          having bool_and(id in (select id from leaving))
        ) freed) as bytes`);
  }

  public sizeOfLeavingComments(prune: OrganizationPrune): Promise<StoredSize> {
    return this.sizeOf(sql`
      select sum(greatest(comments, 1)) as count, sum(bytes) as bytes
      from (${leavingThreads(prune)}) leaving`);
  }

  public async pruneDocuments(prune: OrganizationDeletion): Promise<void> {
    let pruned: StoredSize | null = null;
    while (pruned === null || pruned.count > 0) {
      pruned = await this.db.transaction().execute(async (trx) => {
        if (!(await isPruneGranted(trx, prune.limits.grant))) {
          return NOTHING_PRUNED;
        }
        const documents = await this.lockLeaving(trx, {
          table: "document",
          from: leavingDocuments(prune),
          limit: DOCUMENTS_PER_BATCH,
        });
        const batch = { prune, documents, comments: [], threads: [] };
        const count = await this.bury(trx, batch);
        return { count, bytes: await this.freedBy(trx, documents) };
      });
      prune.onDeleted(pruned);
    }
  }

  public async pruneComments(prune: OrganizationDeletion): Promise<void> {
    let pruned: StoredSize | null = null;
    while (pruned === null || pruned.count > 0) {
      pruned = await this.db.transaction().execute(async (trx) => {
        if (!(await isPruneGranted(trx, prune.limits.grant))) {
          return NOTHING_PRUNED;
        }
        const leavingIds = await this.lockLeaving(trx, {
          table: "comment_thread",
          from: leavingThreads(prune),
          limit: THREADS_PER_BATCH,
        });
        const threads = await this.idsOf(
          trx,
          sql`
            select id from comment_thread
            where id = any(${textArray(leavingIds)}) and pruned_through is null
            order by id`,
        );
        const comments = await this.idsOf(
          trx,
          sql`
            select id from comment
            where thread_id = any(${textArray(leavingIds)})
              and pruned_through is null
            order by id for update`,
        );
        const bytes = await this.bytesOf(trx, { comments, threads });
        const batch = { prune, documents: [], comments, threads };
        return { count: await this.bury(trx, batch), bytes };
      });
      prune.onDeleted(pruned);
    }
  }

  public async listUnusedHashes(organizationId: string): Promise<string[]> {
    const rows = await this.db
      .selectFrom("document")
      .select("content_hash")
      .distinct()
      .where("org_id", "=", organizationId)
      .where("pruned_through", "is not", null)
      .where(sql<boolean>`not ${isNamedByLiveDocument(OF_ROW)}`)
      .where(sql<boolean>`not ${isNamedByReplacedDocument(OF_ROW)}`)
      .execute();
    return rows.map((row) => row.content_hash);
  }

  public whileUnused(
    content: StoredContent,
    erase: () => Promise<void>,
  ): Promise<void> {
    return this.db.transaction().execute(async (trx) => {
      await lockContentToErase(trx, content);
      const named = {
        organizationId: sql`${content.organizationId}`,
        hash: sql`${content.hash}`,
      };
      const isNamed = await isContentNamed(
        trx,
        sql<boolean>`(${isNamedByLiveDocument(named)}
          or ${isNamedByReplacedDocument(named)})`,
      );
      if (!isNamed) {
        await erase();
      }
    });
  }

  private async sizeOf(size: RawBuilder<SizeRow>): Promise<StoredSize> {
    const { rows } = await size.execute(this.db);
    return { bytes: Number(rows[0]?.bytes), count: Number(rows[0]?.count) };
  }

  private async freedBy(
    trx: SyncTransaction,
    documents: readonly string[],
  ): Promise<number> {
    const { rows } = await sql<{ bytes: string | null }>`
      select sum(size) as bytes from (
        select max(size) as size from document
        where id = any(${textArray(documents)})
          and not ${isNamedByLiveDocument(OF_ROW)}
        group by content_hash
      ) freed`.execute(trx);
    return Number(rows[0]?.bytes);
  }

  private async bytesOf(
    trx: SyncTransaction,
    { comments, threads }: Omit<Batch, "prune" | "documents">,
  ): Promise<number> {
    const { rows } = await sql<{ bytes: string | null }>`
      select sum(bytes) as bytes from (
        select pg_column_size(comment.*) as bytes from comment
        where id = any(${textArray(comments)}) and deleted_at is null
        union all
        select pg_column_size(comment_thread.*) from comment_thread
        where id = any(${textArray(threads)}) and deleted_at is null
      ) buried`.execute(trx);
    return Number(rows[0]?.bytes);
  }

  private async lockLeaving(
    trx: SyncTransaction,
    { table, from, limit }: Pick,
  ): Promise<string[]> {
    const picked = await this.idsOf(
      trx,
      sql`select id from (${from}) leaving order by dated, id limit ${limit}`,
    );
    await lockTasks(
      trx,
      sql`select task_id from ${sql.table(table)}
        where id = any(${textArray(picked)})`,
    );
    await this.idsOf(
      trx,
      sql`select id from ${sql.table(table)}
        where id = any(${textArray(picked)}) order by id for update`,
    );
    return this.idsOf(
      trx,
      sql`select id from (${from}) leaving where id = any(${textArray(picked)})`,
    );
  }

  private async idsOf(trx: SyncTransaction, rows: Rows): Promise<string[]> {
    const found = await rows.execute(trx);
    return found.rows.map((row) => row.id);
  }

  private async bury(
    trx: SyncTransaction,
    { prune, documents, comments, threads }: Batch,
  ): Promise<number> {
    const { organizationId, now } = prune;
    const count = documents.length + comments.length + threads.length;
    if (count === 0) {
      return 0;
    }
    const reached = await takeSequence(trx, { organizationId, count });
    let after = reached - count;
    const buried = [
      { table: "document", ids: documents },
      { table: "comment", ids: comments },
      { table: "comment_thread", ids: threads },
    ] as const;
    for (const { table, ids } of buried) {
      await this.tombstone(trx, { table, ids, now, after });
      after += ids.length;
    }
    await notifyReached(trx, { organizationId, seq: reached });
    return count;
  }

  private async tombstone(
    trx: SyncTransaction,
    { table, ids, now, after }: Tombstones,
  ): Promise<void> {
    await sql`
      update ${sql.table(table)} as pruned set
        deleted_at = coalesce(deleted_at, ${now}),
        pruned_through = updated_at,
        updated_at = greatest(${now}, updated_at + interval '1 millisecond'),
        sync_seq = ${after} + numbered.place
        ${EMPTIED[table]}
      from unnest(${textArray(ids)}) with ordinality as numbered(id, place)
      where pruned.id = numbered.id`.execute(trx);
  }
}
