import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";

import type {
  NewChunk,
  NewCopy,
  ConversationFilters,
  ConversationFigures,
  OwnCopiesPage,
  OwnCopy,
  OwnChunk,
  LockedCopy,
  VersionedHead,
  ConversationCopyRepositoryPort,
} from "~/conversations/database/conversation-copy.repository.port";
import {
  CONVERSATIONS_DB,
  type ConversationsDb,
  type ConversationsTransaction,
} from "~/conversations/database/conversations.tables";
import { lockCopiesToOpen } from "~/conversations/database/task-copies-lock.repository";
import type { HeldChunk } from "~/conversations/domain/services/chunk/chunk.domain-service";
import type { StoredSize } from "~/storage/storage.service";

function toHead(row: {
  org_id: string;
  owner: string;
  task_id: string;
  session_id: string;
  conversation_id: string;
  chunks: number;
  pruned_chunks: number;
  raw_bytes: number;
  deletion_asked_at: Date | null;
  version: string;
}): VersionedHead {
  return {
    version: row.version,
    organizationId: row.org_id,
    owner: row.owner,
    taskId: row.task_id,
    sessionId: row.session_id,
    conversationId: row.conversation_id,
    chunks: row.chunks,
    prunedChunks: row.pruned_chunks,
    rawBytes: row.raw_bytes,
    isBeingDeleted: row.deletion_asked_at !== null,
  };
}

class TransactionCopy implements LockedCopy {
  public constructor(
    private readonly trx: ConversationsTransaction,
    private readonly copyId: string,
  ) {}

  public async head(): Promise<VersionedHead | null> {
    const row = await this.trx
      .selectFrom("conversation_copy")
      .select([
        "org_id",
        "owner",
        "task_id",
        "session_id",
        "conversation_id",
        "chunks",
        "pruned_chunks",
        "raw_bytes",
        "deletion_asked_at",
        sql<string>`xmin::text`.as("version"),
      ])
      .where("id", "=", this.copyId)
      .forUpdate()
      .executeTakeFirst();
    return row === undefined ? null : toHead(row);
  }

  public async held(seq: number): Promise<HeldChunk | null> {
    const row = await this.trx
      .selectFrom("conversation_chunk")
      .select(["start", "hash"])
      .where("copy_id", "=", this.copyId)
      .where("seq", "=", seq)
      .executeTakeFirst();
    return row ?? null;
  }

  public async open(copy: NewCopy): Promise<boolean> {
    await lockCopiesToOpen(this.trx, copy);
    const created = await this.trx
      .insertInto("conversation_copy")
      .values({
        id: this.copyId,
        org_id: copy.organizationId,
        owner: copy.owner,
        task_id: copy.taskId,
        session_id: copy.sessionId,
        conversation_id: copy.conversationId,
        chunks: 0,
        raw_bytes: 0,
        stored_bytes: 0,
        created_at: copy.at,
        updated_at: copy.at,
      })
      .onConflict((conflict) => conflict.column("id").doNothing())
      .returning("id")
      .executeTakeFirst();
    return created !== undefined;
  }

  public async addChunk(chunk: NewChunk): Promise<void> {
    await this.trx
      .insertInto("conversation_chunk")
      .values({
        copy_id: this.copyId,
        seq: chunk.seq,
        start: chunk.start,
        raw_size: chunk.rawSize,
        stored_size: chunk.storedSize,
        hash: chunk.hash,
        created_at: chunk.at,
      })
      .execute();
    await this.trx
      .updateTable("conversation_copy")
      .set((eb) => ({
        chunks: eb("chunks", "+", 1),
        raw_bytes: eb("raw_bytes", "+", chunk.rawSize),
        stored_bytes: eb("stored_bytes", "+", chunk.storedSize),
        updated_at: chunk.at,
      }))
      .where("id", "=", this.copyId)
      .execute();
  }

  public async skipChunk(chunk: NewChunk): Promise<void> {
    await this.trx
      .updateTable("conversation_copy")
      .set((eb) => ({
        chunks: eb("chunks", "+", 1),
        raw_bytes: eb("raw_bytes", "+", chunk.rawSize),
        pruned_chunks: chunk.seq + 1,
        updated_at: chunk.at,
      }))
      .where("id", "=", this.copyId)
      .execute();
  }

  public async renewVersion(): Promise<void> {
    await this.trx
      .updateTable("conversation_copy")
      .set((eb) => ({ stored_bytes: eb.ref("stored_bytes") }))
      .where("id", "=", this.copyId)
      .execute();
  }

  public async askDeletion(at: Date): Promise<void> {
    await this.trx
      .updateTable("conversation_copy")
      .set({ deletion_asked_at: at })
      .where("id", "=", this.copyId)
      .execute();
  }

  public async close(): Promise<void> {
    await this.trx
      .deleteFrom("conversation_copy")
      .where("id", "=", this.copyId)
      .execute();
  }
}

@Injectable()
export class ConversationCopyRepository implements ConversationCopyRepositoryPort {
  public constructor(
    @Inject(CONVERSATIONS_DB) private readonly db: ConversationsDb,
  ) {}

  public withCopy<T>(
    copyId: string,
    work: (copy: LockedCopy) => Promise<T>,
  ): Promise<T> {
    return this.db
      .transaction()
      .execute((trx) => work(new TransactionCopy(trx, copyId)));
  }

  public async listOwn({
    organizationId,
    owner,
    sessionIds,
    before,
    limit,
  }: OwnCopiesPage): Promise<OwnCopy[]> {
    const rows = await this.db
      .selectFrom("conversation_copy")
      .select([
        "id",
        "conversation_id",
        "session_id",
        "chunks",
        "pruned_chunks",
        "raw_bytes",
        "updated_at",
      ])
      .where("org_id", "=", organizationId)
      .where("owner", "=", owner)
      .where("session_id", "in", sessionIds)
      .where("deletion_asked_at", "is", null)
      .where("chunks", ">", 0)
      .$if(before !== null, (query) => query.where("id", "<", before))
      .orderBy("id", "desc")
      .limit(limit)
      .execute();
    return rows.map((row) => ({
      id: row.id,
      conversationId: row.conversation_id,
      sessionId: row.session_id,
      chunks: row.chunks,
      rawBytes: row.raw_bytes,
      isComplete: row.pruned_chunks === 0,
      updatedAt: row.updated_at,
    }));
  }

  public async ownChunk({
    organizationId,
    owner,
    copyId,
    seq,
  }: OwnChunk): Promise<{ hash: string | null } | null> {
    const row = await this.db
      .selectFrom("conversation_copy as copy")
      .leftJoin("conversation_chunk as chunk", (join) =>
        join.onRef("chunk.copy_id", "=", "copy.id").on("chunk.seq", "=", seq),
      )
      .select(["copy.chunks", "chunk.hash"])
      .where("copy.id", "=", copyId)
      .where("copy.org_id", "=", organizationId)
      .where("copy.owner", "=", owner)
      .where("copy.deletion_asked_at", "is", null)
      .executeTakeFirst();
    if (row === undefined || seq >= row.chunks) {
      return null;
    }
    return { hash: row.hash };
  }

  public async figures({
    organizationId,
    since,
    until,
    memberId,
  }: ConversationFilters): Promise<ConversationFigures[]> {
    const rows = await this.db
      .selectFrom("conversation_copy")
      .select((eb) => [
        "owner",
        "task_id",
        eb.fn.count<string>("session_id").distinct().as("conversations"),
        eb.fn.sum<string>("stored_bytes").as("stored"),
      ])
      .where("org_id", "=", organizationId)
      .where("created_at", ">=", since)
      .where("chunks", ">", 0)
      .$if(until !== null, (query) => query.where("created_at", "<", until))
      .$if(memberId !== null, (query) => query.where("owner", "=", memberId))
      .groupBy(["owner", "task_id"])
      .execute();
    return rows.map((row) => ({
      memberId: row.owner,
      taskId: row.task_id,
      conversations: Number(row.conversations),
      storedBytes: Number(row.stored),
    }));
  }

  public async stored(organizationId: string): Promise<StoredSize> {
    const { bytes, count } = await this.db
      .selectFrom("conversation_copy")
      .select((eb) => [
        eb.fn.sum<string | null>("stored_bytes").as("bytes"),
        eb.fn.countAll<string>().as("count"),
      ])
      .where("org_id", "=", organizationId)
      .where("chunks", ">", 0)
      .executeTakeFirstOrThrow();
    return { bytes: Number(bytes), count: Number(count) };
  }
}
