import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";

import type {
  CopiesToMark,
  NewChunk,
  NewCopy,
  ConversationFilters,
  ConversationFigures,
  OwnCopiesPage,
  OwnCopy,
  OwnChunk,
  OwnMainCopy,
  OwnSideFile,
  OwnSideFilesPage,
  MainCopyNames,
  SealedSideFile,
  LockedCopy,
  VersionedHead,
  ConversationCopyRepositoryPort,
} from "~/conversations/database/conversation-copy.repository.port";
import {
  CONVERSATIONS_DB,
  type ConversationsDb,
  type ConversationsTransaction,
} from "~/conversations/database/conversations.tables";
import {
  replacedIdsOf,
  sealSideFile,
} from "~/conversations/database/side-file-seal.repository";
import { lockCopiesToOpen } from "~/conversations/database/task-copies-lock.repository";
import type {
  HeldChunk,
  OtherSideFiles,
  SideOf,
} from "~/conversations/domain/services/chunk/chunk.domain-service";
import type { MeasuredSize, StoredShare } from "~/storage/storage.service";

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
  side_of: string | null;
  side_path: string | null;
  erased_at: Date | null;
  version: string;
}): VersionedHead {
  return {
    version: row.version,
    isFolderErased: row.erased_at !== null,
    organizationId: row.org_id,
    owner: row.owner,
    taskId: row.task_id,
    sessionId: row.session_id,
    conversationId: row.conversation_id,
    chunks: row.chunks,
    prunedChunks: row.pruned_chunks,
    rawBytes: row.raw_bytes,
    isBeingDeleted: row.deletion_asked_at !== null,
    side:
      row.side_of === null || row.side_path === null
        ? null
        : { copyId: row.side_of, path: row.side_path },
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
        "side_of",
        "side_path",
        "erased_at",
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
        side_of: copy.side?.copyId ?? null,
        side_path: copy.side?.path ?? null,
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
        erased_at: null,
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
      .set({ erased_at: null })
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

  public async isMainHeld(mainId: string): Promise<boolean> {
    const main = await this.trx
      .selectFrom("conversation_copy")
      .select("id")
      .where("id", "=", mainId)
      .where("deletion_asked_at", "is", null)
      .executeTakeFirst();
    return main !== undefined;
  }

  public async wasReplaced({ copyId, path }: SideOf): Promise<boolean> {
    const newer = await this.trx
      .selectFrom("conversation_copy")
      .select("replaced_ids_json")
      .where("side_of", "=", copyId)
      .where("side_path", "=", path)
      .where("deletion_asked_at", "is", null)
      .where("replaced_ids_json", "is not", null)
      .execute();
    return newer.some(({ replaced_ids_json }) =>
      replacedIdsOf(replaced_ids_json).includes(this.copyId),
    );
  }

  public async otherSideFiles({
    copyId,
    path,
  }: SideOf): Promise<OtherSideFiles> {
    const { files, bytes } = await this.trx
      .selectFrom("conversation_copy")
      .select((eb) => [
        eb.fn.countAll<string>().as("files"),
        eb.fn.sum<string | null>("raw_bytes").as("bytes"),
      ])
      .where("side_of", "=", copyId)
      .where("id", "!=", this.copyId)
      .where((eb) =>
        eb.or([eb("side_path", "!=", path), eb("whole_hash", "is", null)]),
      )
      .where("deletion_asked_at", "is", null)
      .executeTakeFirstOrThrow();
    return { files: Number(files), rawBytes: Number(bytes) };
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
      .where("side_of", "is", null)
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

  public async namesOfMain({
    organizationId,
    owner,
    copyId,
  }: OwnMainCopy): Promise<MainCopyNames | null> {
    const row = await this.db
      .selectFrom("conversation_copy")
      .select(["task_id", "session_id", "conversation_id"])
      .where("id", "=", copyId)
      .where("org_id", "=", organizationId)
      .where("owner", "=", owner)
      .where("side_of", "is", null)
      .where("deletion_asked_at", "is", null)
      .executeTakeFirst();
    return row === undefined
      ? null
      : {
          taskId: row.task_id,
          sessionId: row.session_id,
          conversationId: row.conversation_id,
        };
  }

  public sealSideFile(sealed: SealedSideFile): Promise<string[] | null> {
    return this.db.transaction().execute((trx) => sealSideFile(trx, sealed));
  }

  public async listOwnSideFiles({
    organizationId,
    owner,
    copyId,
    before,
    limit,
  }: OwnSideFilesPage): Promise<OwnSideFile[]> {
    const rows = await this.db
      .selectFrom("conversation_copy")
      .select([
        "id",
        "side_path",
        "chunks",
        "pruned_chunks",
        "raw_bytes",
        "whole_hash",
      ])
      .where("side_of", "=", copyId)
      .where("org_id", "=", organizationId)
      .where("owner", "=", owner)
      .where("whole_hash", "is not", null)
      .where("deletion_asked_at", "is", null)
      .$if(before !== null, (query) => query.where("id", "<", before))
      .orderBy("id", "desc")
      .limit(limit)
      .execute();
    return rows.map((row) => ({
      id: row.id,
      path: row.side_path ?? "",
      chunks: row.chunks,
      rawBytes: row.raw_bytes,
      hash: row.whole_hash ?? "",
      isComplete: row.pruned_chunks === 0,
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

  public async stored(organizationId: string): Promise<MeasuredSize> {
    const { bytes, count, held } = await this.db
      .selectFrom("conversation_copy as copy")
      .leftJoin("conversation_copy as main", "main.id", "copy.side_of")
      .select((eb) => [
        eb.fn.sum<string | null>("copy.stored_bytes").as("bytes"),
        eb.fn
          .countAll<string>()
          .filterWhere("copy.side_of", "is", null)
          .as("count"),
        eb.fn
          .sum<string | null>("copy.stored_bytes")
          .filterWhere(
            eb.fn.coalesce("main.moved_at", "copy.moved_at"),
            "is not",
            null,
          )
          .as("held"),
      ])
      .where("copy.org_id", "=", organizationId)
      .where("copy.chunks", ">", 0)
      .executeTakeFirstOrThrow();
    return {
      bytes: Number(bytes),
      count: Number(count),
      heldBytes: Number(held),
    };
  }

  public async shares(organizationId: string): Promise<StoredShare[]> {
    const rows = await this.db
      .selectFrom("conversation_copy")
      .select((eb) => [
        "owner",
        "task_id",
        eb.fn.sum<string>("stored_bytes").as("bytes"),
        eb.fn.countAll<string>().filterWhere("side_of", "is", null).as("count"),
      ])
      .where("org_id", "=", organizationId)
      .where("chunks", ">", 0)
      .groupBy(["owner", "task_id"])
      .execute();
    return rows.map((row) => ({
      memberId: row.owner,
      taskId: row.task_id,
      bytes: Number(row.bytes),
      count: Number(row.count),
    }));
  }

  public async markMoved({
    organizationId,
    owner,
    copyIds,
    movedAt,
  }: CopiesToMark): Promise<string[]> {
    if (copyIds.length === 0) {
      return [];
    }
    const rows = await this.db
      .updateTable("conversation_copy")
      .set({ moved_at: movedAt })
      .where("id", "in", copyIds)
      .where("org_id", "=", organizationId)
      .where("owner", "=", owner)
      .where("side_of", "is", null)
      .where("deletion_asked_at", "is", null)
      .returning("id")
      .execute();
    return rows.map(({ id }) => id);
  }
}
