import { Inject, Injectable } from "@nestjs/common";
import { type RawBuilder, sql } from "kysely";

import { lockTasks, ofArchivedTask } from "~/libs/postgres/archived-tasks";
import { leaving } from "~/libs/postgres/leaving-rows.repository";
import { isPruneGranted } from "~/libs/postgres/prune-grant";
import type { StoredShare, StoredSize } from "~/storage/storage.service";
import {
  isContentNamed,
  isNamedByLiveDocument,
  lockContentToErase,
} from "~/sync/database/content-lock.repository";
import type {
  LeavingContent,
  ReplacedContent,
  ReplacedDocumentRepositoryPort,
} from "~/sync/database/replaced-document.repository.port";
import type { OrganizationPrune } from "~/sync/database/sync-prune.repository.port";
import { SYNC_DB, type SyncDb } from "~/sync/database/sync.tables";

interface ReplacedRow {
  content_hash: string;
  size: number;
  owner: string;
  task_id: string;
  replaced_at: Date;
}

interface SizeRow {
  bytes: string | null;
  count: string;
}

function replaced(organizationId: string): RawBuilder<ReplacedRow> {
  return sql`
    select content_hash, size, owner, task_id, replaced_at
    from replaced_document
    where org_id = ${organizationId} and not ${isNamedByLiveDocument({
      organizationId: sql.ref("replaced_document.org_id"),
      hash: sql.ref("replaced_document.content_hash"),
    })}`;
}

function leavingContents(prune: OrganizationPrune): RawBuilder<ReplacedRow> {
  return sql`
    select content_hash, size, owner, task_id, replaced_at from (
      select contents.*, sum(size) filter (where not archived) over (
        order by replaced_at desc, content_hash desc rows unbounded preceding
      ) as newer_bytes
      from (
        select
          kept.*,
          ${ofArchivedTask(sql`task_id`, prune.limits.archivedBefore)}
            as archived
        from (${replaced(prune.organizationId)}) kept
      ) contents
    ) sized
    where ${leaving({
      ...prune,
      date: sql`replaced_at`,
      newerBytes: sql`newer_bytes`,
      archived: sql`archived`,
    })}`;
}

@Injectable()
export class ReplacedDocumentRepository implements ReplacedDocumentRepositoryPort {
  public constructor(@Inject(SYNC_DB) private readonly db: SyncDb) {}

  public stored(organizationId: string): Promise<StoredSize> {
    return this.sizeOf(replaced(organizationId));
  }

  public async shares(organizationId: string): Promise<StoredShare[]> {
    const { rows } = await sql<SizeRow & { owner: string; task_id: string }>`
      select owner, task_id, sum(size) as bytes, count(*) as count
      from (${replaced(organizationId)}) contents
      group by owner, task_id`.execute(this.db);
    return rows.map((row) => ({
      memberId: row.owner,
      taskId: row.task_id,
      bytes: Number(row.bytes),
      count: Number(row.count),
    }));
  }

  public sizeOfLeaving(prune: OrganizationPrune): Promise<StoredSize> {
    return this.sizeOf(leavingContents(prune));
  }

  public async listLeaving(
    prune: OrganizationPrune,
  ): Promise<ReplacedContent[]> {
    const { rows } = await sql<ReplacedRow>`
      select * from (${leavingContents(prune)}) leaving
      order by replaced_at, content_hash`.execute(this.db);
    return rows.map((row) => ({
      organizationId: prune.organizationId,
      hash: row.content_hash,
      replacedAt: row.replaced_at,
    }));
  }

  public forget({
    content,
    limits: { archivedBefore, grant },
    erase,
  }: LeavingContent): Promise<StoredSize | null> {
    return this.db.transaction().execute(async (trx) => {
      if (!(await isPruneGranted(trx, grant))) {
        return null;
      }
      await lockContentToErase(trx, content);
      await lockTasks(
        trx,
        sql`select task_id from replaced_document
          where org_id = ${content.organizationId}
            and content_hash = ${content.hash}`,
      );
      const isLive = await isContentNamed(
        trx,
        isNamedByLiveDocument({
          organizationId: sql`${content.organizationId}`,
          hash: sql`${content.hash}`,
        }),
      );
      if (isLive) {
        return null;
      }
      const forgotten = await trx
        .deleteFrom("replaced_document")
        .where("org_id", "=", content.organizationId)
        .where("content_hash", "=", content.hash)
        .where(
          sql<Date>`date_trunc('milliseconds', replaced_at)`,
          "<=",
          content.replacedAt,
        )
        .$if(archivedBefore !== null, (query) =>
          query.where(ofArchivedTask(sql`task_id`, archivedBefore)),
        )
        .returning("size")
        .executeTakeFirst();
      if (forgotten === undefined) {
        return null;
      }
      await erase();
      return { bytes: forgotten.size, count: 1 };
    });
  }

  private async sizeOf(contents: RawBuilder<ReplacedRow>): Promise<StoredSize> {
    const { rows } = await sql<SizeRow>`
      select sum(size) as bytes, count(*) as count
      from (${contents}) contents`.execute(this.db);
    return { bytes: Number(rows[0]?.bytes), count: Number(rows[0]?.count) };
  }
}
