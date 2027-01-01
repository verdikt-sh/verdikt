import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  CONVERSATION_UPLOAD_DB,
  type ConversationUploadDb,
} from "@repo/core/modules/conversation-upload/database/conversation-upload.tables";
import type { ConversationUploadRepositoryPort } from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository.port";
import { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import type { ConversationUploadOwner } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.types";
import { ConversationUploadMapper } from "@repo/core/modules/conversation-upload/mappers/conversation-upload.mapper";

@Injectable()
export class ConversationUploadRepository implements ConversationUploadRepositoryPort {
  readonly #mapper = new ConversationUploadMapper();

  public constructor(
    @Inject(CONVERSATION_UPLOAD_DB) private readonly db: ConversationUploadDb,
  ) {}

  public async findAll(): Promise<ConversationUploadAggregate[]> {
    const rows = await this.db
      .selectFrom("conversation_upload")
      .selectAll()
      .orderBy("updated_at")
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(
    id: AggregateID,
  ): Promise<ConversationUploadAggregate | null> {
    const row = await this.db
      .selectFrom("conversation_upload")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async findOfConversation(
    { orgId, owner }: ConversationUploadOwner,
    conversationId: string,
  ): Promise<ConversationUploadAggregate | null> {
    const row = await this.db
      .selectFrom("conversation_upload")
      .selectAll()
      .where("org_id", "=", orgId)
      .where("owner", "=", owner)
      .where("conversation_id", "=", conversationId)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async findOfSessions(
    sessionIds: readonly string[],
  ): Promise<ConversationUploadAggregate[]> {
    const rows = await readList(sessionIds, (asked) =>
      this.db
        .selectFrom("conversation_upload")
        .selectAll()
        .where("session_id", "in", asked)
        .orderBy("updated_at")
        .orderBy("id")
        .execute(),
    );
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findFollowedSince(
    { orgId, owner }: ConversationUploadOwner,
    since: Date,
  ): Promise<ConversationUploadAggregate[]> {
    const rows = await this.db
      .selectFrom("conversation_upload")
      .selectAll()
      .where("org_id", "=", orgId)
      .where("owner", "=", owner)
      .where("state", "=", "following")
      .where("updated_at", ">=", since)
      .orderBy("updated_at")
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async save(
    uploads:
      | ConversationUploadAggregate
      | readonly ConversationUploadAggregate[],
  ): Promise<void> {
    const rows = (
      uploads instanceof ConversationUploadAggregate ? [uploads] : uploads
    ).map((upload) => this.#mapper.toPersistence(upload));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("conversation_upload")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("id").doUpdateSet((update) => ({
            session_id: update.ref("excluded.session_id"),
            task_id: update.ref("excluded.task_id"),
            file: update.ref("excluded.file"),
            copy_id: update.ref("excluded.copy_id"),
            offset: update.ref("excluded.offset"),
            next_seq: update.ref("excluded.next_seq"),
            pending_end: update.ref("excluded.pending_end"),
            tail_start: update.ref("excluded.tail_start"),
            tail_hash: update.ref("excluded.tail_hash"),
            state: update.ref("excluded.state"),
            refusal: update.ref("excluded.refusal"),
            updated_at: update.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  public async deleteOfTask({
    taskId,
    orgId,
  }: {
    taskId: string;
    orgId: string;
  }): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("conversation_upload")
        .where("org_id", "=", orgId)
        .where("task_id", "=", taskId)
        .execute();
    });
  }

  public async deleteOfOrganisation(orgId: string): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("conversation_upload")
        .where("org_id", "=", orgId)
        .execute();
    });
  }

  public async deleteOutside(orgIds: readonly string[]): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("conversation_upload")
        .$if(orgIds.length > 0, (query) =>
          query.where("org_id", "not in", orgIds),
        )
        .execute();
    });
  }

  public async delete(upload: ConversationUploadAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("conversation_upload")
          .where("id", "=", upload.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
