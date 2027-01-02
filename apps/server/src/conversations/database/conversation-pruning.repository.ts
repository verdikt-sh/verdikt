import { Inject, Injectable } from "@nestjs/common";
import { sql, type SqlBool } from "kysely";

import type {
  ConversationPrune,
  CopiesTrim,
  FolderErasure,
  LeavingCopy,
  TaskCopies,
  TrimmedCopy,
  UnfinishedFiles,
  ConversationPruningRepositoryPort,
} from "~/conversations/database/conversation-pruning.repository.port";
import {
  CONVERSATIONS_DB,
  type ConversationsDb,
  type ConversationsTransaction,
} from "~/conversations/database/conversations.tables";
import { emptyToDelete } from "~/conversations/database/emptied-copies.repository";
import {
  chunksStillLeaving,
  type LeavingChunkRow,
  leavingCopies,
} from "~/conversations/database/leaving-copies.repository";
import { lockCopiesToDelete } from "~/conversations/database/task-copies-lock.repository";
import {
  sizeOf,
  type TrimmedChunk,
} from "~/conversations/domain/conversation-copy/trimmed-chunk";
import { lockTasks } from "~/libs/postgres/archived-tasks";
import { isPruneGranted } from "~/libs/postgres/prune-grant";
import { textArray } from "~/libs/postgres/text-array";
import type { MeasuredSize } from "~/storage/storage.service";

function neededChunks(
  rows: readonly LeavingChunkRow[],
  room: number,
): Map<string, TrimmedChunk[]> {
  const needed = new Map<string, TrimmedChunk[]>();
  let freed = 0;
  for (const { copy_id: copyId, seq, hash, size, is_by_policy } of rows) {
    if (is_by_policy || freed < room) {
      freed += is_by_policy ? 0 : size;
      needed.set(copyId, [...(needed.get(copyId) ?? []), { seq, hash, size }]);
    }
  }
  return needed;
}

async function countBytesOf(
  db: ConversationsDb,
  organizationId: string,
): Promise<number> {
  const { total } = await db
    .selectFrom("conversation_copy")
    .select(sql<string>`coalesce(sum(stored_bytes), 0)`.as("total"))
    .where("org_id", "=", organizationId)
    .executeTakeFirstOrThrow();
  return Number(total);
}

async function removeChunks(
  trx: ConversationsTransaction,
  trimmed: ReadonlyMap<string, readonly TrimmedChunk[]>,
): Promise<Set<string>> {
  const copies = [...trimmed].map(([copyId, chunks]) => ({
    copyId,
    last: chunks.at(-1)?.seq ?? -1,
    size: sizeOf(chunks),
  }));
  const cut = sql`unnest(
      ${textArray(copies.map(({ copyId }) => copyId))},
      ${textArray(copies.map(({ last }) => String(last)))}::integer[],
      ${textArray(copies.map(({ size }) => String(size)))}::bigint[]
    ) as cut(copy_id, last, size)`;
  await sql`
    delete from conversation_chunk chunk using ${cut}
    where chunk.copy_id = cut.copy_id and chunk.seq <= cut.last`.execute(trx);
  const { rows } = await sql<{ id: string; is_emptied: boolean }>`
    update conversation_copy copy set
      pruned_chunks = greatest(copy.pruned_chunks, cut.last + 1),
      stored_bytes = copy.stored_bytes - cut.size,
      erased_at = null
    from ${cut} where copy.id = cut.copy_id
    returning copy.id, copy.stored_bytes = 0 as is_emptied`.execute(trx);
  return new Set(rows.flatMap(({ id, is_emptied }) => (is_emptied ? id : [])));
}

@Injectable()
export class ConversationPruningRepository implements ConversationPruningRepositoryPort {
  public constructor(
    @Inject(CONVERSATIONS_DB) private readonly db: ConversationsDb,
  ) {}

  public countBytes(organizationId: string): Promise<number> {
    return countBytesOf(this.db, organizationId);
  }

  public async findLeaving(prune: ConversationPrune): Promise<MeasuredSize> {
    const { rows } = await sql<{
      bytes: string | null;
      count: string;
      held: string | null;
    }>`
      select
        sum(bytes) as bytes,
        count(distinct main_id) as count,
        sum(bytes) filter (where is_moved) as held
      from (${leavingCopies(prune)}) leaving`.execute(this.db);
    return {
      bytes: Number(rows[0]?.bytes),
      count: Number(rows[0]?.count),
      heldBytes: Number(rows[0]?.held),
    };
  }

  public async listLeaving(prune: ConversationPrune): Promise<LeavingCopy[]> {
    const { rows } = await leavingCopies(prune).execute(this.db);
    return rows.map((row) => ({
      copyId: row.copy_id,
      dated: row.dated,
      newerBytes: row.newer_bytes,
      throughSeq: row.through_seq,
    }));
  }

  public trim({ copies, prune, budget }: CopiesTrim): Promise<TrimmedCopy[]> {
    const { organizationId, limits } = prune;
    const ids = textArray(copies.map(({ copyId }) => copyId));
    return this.db.transaction().execute(async (trx) => {
      if (!(await isPruneGranted(trx, limits.grant))) {
        return [];
      }
      await lockTasks(
        trx,
        sql`select task_id from conversation_copy where id = any(${ids})`,
      );
      const locked = await trx
        .selectFrom("conversation_copy")
        .select("id")
        .where(sql<SqlBool>`id = any(${ids})`)
        .orderBy("id")
        .forUpdate()
        .skipLocked()
        .execute();
      const over =
        limits.maxBytes === null
          ? 0
          : (await countBytesOf(trx, organizationId)) - limits.maxBytes;
      const { rows } = await chunksStillLeaving(prune, {
        copies,
        locked: locked.map(({ id }) => id),
      }).execute(trx);
      const trimmed = neededChunks(rows, Math.min(over, budget ?? over));
      if (trimmed.size === 0) {
        return [];
      }
      const emptied = await removeChunks(trx, trimmed);
      return [...trimmed].map(([copyId, chunks]) => ({
        copyId,
        chunks,
        isEmptied: emptied.has(copyId),
      }));
    });
  }

  public async listEmptied(organizationId: string): Promise<string[]> {
    const rows = await this.db
      .selectFrom("conversation_copy")
      .select("id")
      .where("org_id", "=", organizationId)
      .where("stored_bytes", "=", 0)
      .where("erased_at", "is", null)
      .where("deletion_asked_at", "is", null)
      .execute();
    return rows.map(({ id }) => id);
  }

  public async eraseEmptied({
    copyId,
    at,
    erase,
  }: FolderErasure): Promise<boolean> {
    const erased = await this.db.transaction().execute(async (trx) => {
      const empty = await trx
        .updateTable("conversation_copy")
        .set({ stored_bytes: 0 })
        .where("id", "=", copyId)
        .where("stored_bytes", "=", 0)
        .where("erased_at", "is", null)
        .returning("id")
        .executeTakeFirst();
      if (empty === undefined) {
        return false;
      }
      try {
        await erase();
      } catch (error) {
        return { error };
      }
      await trx
        .updateTable("conversation_copy")
        .set({ erased_at: at })
        .where("id", "=", copyId)
        .execute();
      return true;
    });
    if (typeof erased === "object") {
      throw erased.error;
    }
    return erased;
  }

  public askDeletionOfUnfinished({
    organizationId,
    idleSince,
    at,
    grant,
  }: UnfinishedFiles): Promise<void> {
    return this.db.transaction().execute(async (trx) => {
      if (!(await isPruneGranted(trx, grant))) {
        return;
      }
      const rows = await trx
        .selectFrom("conversation_copy")
        .select("id")
        .where("org_id", "=", organizationId)
        .where("side_of", "is not", null)
        .where("whole_hash", "is", null)
        .where((eb) =>
          eb(
            "side_of",
            "not in",
            eb
              .selectFrom("conversation_copy as main")
              .select("main.id")
              .where("main.org_id", "=", organizationId)
              .where("main.moved_at", "is not", null),
          ),
        )
        .where("updated_at", "<", idleSince)
        .where("deletion_asked_at", "is", null)
        .orderBy("id")
        .forUpdate()
        .skipLocked()
        .execute();
      await emptyToDelete(trx, { ids: rows.map(({ id }) => id), at });
    });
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
        .where("moved_at", "is", null)
        .where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom("conversation_copy as main")
                .select("main.id")
                .whereRef("main.id", "=", "conversation_copy.side_of")
                .where("main.moved_at", "is not", null),
            ),
          ),
        )
        .orderBy("id")
        .forUpdate()
        .execute();
      const ids = rows.map(({ id }) => id);
      await emptyToDelete(trx, { ids, at });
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
