import { Inject, Injectable } from "@nestjs/common";
import { type RawBuilder, sql } from "kysely";

import type {
  ConversationPrune,
  CopyTrim,
  TaskCopies,
  ConversationPruningRepositoryPort,
} from "~/conversations/database/conversation-pruning.repository.port";
import {
  CONVERSATIONS_DB,
  type ConversationsDb,
} from "~/conversations/database/conversations.tables";
import { lockCopiesToDelete } from "~/conversations/database/task-copies-lock.repository";
import {
  sizeOf,
  type TrimmedChunk,
} from "~/conversations/domain/conversation-copy/trimmed-chunk";
import { leaving } from "~/libs/postgres/leaving-rows";
import type { StoredSize } from "~/storage/storage.service";

interface LeavingChunk {
  copy_id: string;
  seq: number;
  hash: string;
  size: number | string;
}

function leavingChunks(
  { organizationId, newestCopyId, ...prune }: ConversationPrune,
  copyId: string | null,
): RawBuilder<LeavingChunk> {
  const scope = copyId === null ? sql`true` : sql`chunk.copy_id = ${copyId}`;
  return sql`
    select copy_id, seq, hash, size from (
      select
        chunk.copy_id,
        chunk.seq,
        chunk.hash,
        chunk.stored_size as size,
        copy.updated_at as dated,
        copy.newer_copies + sum(chunk.stored_size) over (
          partition by chunk.copy_id order by chunk.seq desc
          rows unbounded preceding
        ) as newer_bytes
      from conversation_chunk chunk
      join (
        select
          id,
          updated_at,
          sum(stored_bytes) over (
            order by
              id is not distinct from ${newestCopyId}::text desc,
              updated_at desc,
              id desc
            rows unbounded preceding
          ) - stored_bytes as newer_copies
        from conversation_copy
        where org_id = ${organizationId}
      ) copy on copy.id = chunk.copy_id
      where ${scope}
    ) sized
    where ${leaving({ ...prune, date: sql`dated`, newerBytes: sql`newer_bytes` })}`;
}

function withinBudget(
  chunks: readonly TrimmedChunk[],
  budget: number | null,
): TrimmedChunk[] {
  let freed = 0;
  return chunks.filter(({ size }) => {
    const isNeeded = budget === null || freed < budget;
    freed += isNeeded ? size : 0;
    return isNeeded;
  });
}

@Injectable()
export class ConversationPruningRepository implements ConversationPruningRepositoryPort {
  public constructor(
    @Inject(CONVERSATIONS_DB) private readonly db: ConversationsDb,
  ) {}

  public async countBytes(organizationId: string): Promise<number> {
    const { total } = await this.db
      .selectFrom("conversation_copy")
      .select(sql<string>`coalesce(sum(stored_bytes), 0)`.as("total"))
      .where("org_id", "=", organizationId)
      .executeTakeFirstOrThrow();
    return Number(total);
  }

  public async listOldest({
    organizationId,
    newestCopyId,
  }: ConversationPrune): Promise<string[]> {
    const copies = await this.db
      .selectFrom("conversation_copy")
      .select("id")
      .where("org_id", "=", organizationId)
      .where("stored_bytes", ">", 0)
      .orderBy("updated_at")
      .orderBy("id")
      .execute();
    const ids = copies.map(({ id }) => id);
    return [
      ...ids.filter((id) => id !== newestCopyId),
      ...ids.filter((id) => id === newestCopyId),
    ];
  }

  public async findLeaving(prune: ConversationPrune): Promise<StoredSize> {
    const { rows } = await sql<{ bytes: string | null; count: string }>`
      select sum(size) as bytes, count(distinct copy_id) as count
      from (${leavingChunks(prune, null)}) leaving`.execute(this.db);
    return { bytes: Number(rows[0]?.bytes), count: Number(rows[0]?.count) };
  }

  public trim({ copyId, prune, budget }: CopyTrim): Promise<TrimmedChunk[]> {
    return this.db.transaction().execute(async (trx) => {
      await trx
        .selectFrom("conversation_copy")
        .select("id")
        .where("id", "=", copyId)
        .forUpdate()
        .execute();
      const { rows } = await sql<LeavingChunk>`
        ${leavingChunks(prune, copyId)} order by seq`.execute(trx);
      const trimmed = withinBudget(
        rows.map(({ seq, hash, size }) => ({ seq, hash, size: Number(size) })),
        budget,
      );
      const last = trimmed.at(-1);
      if (last === undefined) {
        return [];
      }
      await trx
        .deleteFrom("conversation_chunk")
        .where("copy_id", "=", copyId)
        .where("seq", "<=", last.seq)
        .execute();
      await trx
        .updateTable("conversation_copy")
        .set((eb) => ({
          pruned_chunks: sql<number>`greatest(pruned_chunks, ${last.seq + 1}::integer)`,
          stored_bytes: eb("stored_bytes", "-", sizeOf(trimmed)),
        }))
        .where("id", "=", copyId)
        .execute();
      return trimmed;
    });
  }

  public async listEmptied(organizationId: string): Promise<string[]> {
    const rows = await this.db
      .selectFrom("conversation_copy")
      .select("id")
      .where("org_id", "=", organizationId)
      .where("pruned_chunks", ">", 0)
      .where("stored_bytes", "=", 0)
      .execute();
    return rows.map(({ id }) => id);
  }

  public async whileEmpty(
    copyId: string,
    work: () => Promise<void>,
  ): Promise<void> {
    const failure = await this.db.transaction().execute(async (trx) => {
      const empty = await trx
        .updateTable("conversation_copy")
        .set({ stored_bytes: 0 })
        .where("id", "=", copyId)
        .where("stored_bytes", "=", 0)
        .returning("id")
        .executeTakeFirst();
      if (empty === undefined) {
        return null;
      }
      try {
        await work();
        return null;
      } catch (error) {
        return { error };
      }
    });
    if (failure !== null) {
      throw failure.error;
    }
  }

  public emptyCopiesOfTask(copies: TaskCopies, at: Date): Promise<string[]> {
    return this.db.transaction().execute(async (trx) => {
      await lockCopiesToDelete(trx, copies);
      const rows = await trx
        .selectFrom("conversation_copy")
        .select("id")
        .where("org_id", "=", copies.organizationId)
        .where("owner", "=", copies.owner)
        .where("task_id", "=", copies.taskId)
        .orderBy("id")
        .forUpdate()
        .execute();
      const ids = rows.map(({ id }) => id);
      if (ids.length === 0) {
        return [];
      }
      await trx
        .deleteFrom("conversation_chunk")
        .where("copy_id", "in", ids)
        .execute();
      await trx
        .updateTable("conversation_copy")
        .set((eb) => ({
          pruned_chunks: eb.ref("chunks"),
          stored_bytes: 0,
          deletion_asked_at: at,
        }))
        .where("id", "in", ids)
        .execute();
      return ids;
    });
  }

  public async listBeingDeleted(organizationId: string): Promise<string[]> {
    const rows = await this.db
      .selectFrom("conversation_copy")
      .select("id")
      .where("org_id", "=", organizationId)
      .where("deletion_asked_at", "is not", null)
      .execute();
    return rows.map(({ id }) => id);
  }

  public async deleteCopy(
    copyId: string,
    eraseBlobs: () => Promise<void>,
  ): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      const copy = await trx
        .selectFrom("conversation_copy")
        .select("id")
        .where("id", "=", copyId)
        .where("deletion_asked_at", "is not", null)
        .forUpdate()
        .executeTakeFirst();
      if (copy === undefined) {
        return;
      }
      await eraseBlobs();
      await trx
        .deleteFrom("conversation_copy")
        .where("id", "=", copyId)
        .execute();
    });
  }
}
