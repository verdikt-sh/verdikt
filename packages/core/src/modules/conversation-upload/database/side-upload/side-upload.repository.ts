import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  CONVERSATION_UPLOAD_DB,
  type ConversationUploadDb,
} from "@repo/core/modules/conversation-upload/database/conversation-upload.tables";
import type { SideUploadRepositoryPort } from "@repo/core/modules/conversation-upload/database/side-upload/side-upload.repository.port";
import { SideUploadAggregate } from "@repo/core/modules/conversation-upload/domain/side-upload/side-upload.aggregate";
import { SideUploadMapper } from "@repo/core/modules/conversation-upload/mappers/side-upload.mapper";

@Injectable()
export class SideUploadRepository implements SideUploadRepositoryPort {
  readonly #mapper = new SideUploadMapper();

  public constructor(
    @Inject(CONVERSATION_UPLOAD_DB) private readonly db: ConversationUploadDb,
  ) {}

  public async findAll(): Promise<SideUploadAggregate[]> {
    const rows = await this.db
      .selectFrom("conversation_side_upload")
      .selectAll()
      .orderBy("upload_id")
      .orderBy("path")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public findOfUpload(uploadId: string): Promise<SideUploadAggregate[]> {
    return this.findOfUploads([uploadId]);
  }

  public async findOfUploads(
    uploadIds: readonly string[],
  ): Promise<SideUploadAggregate[]> {
    const rows = await readList(uploadIds, (asked) =>
      this.db
        .selectFrom("conversation_side_upload")
        .selectAll()
        .where("upload_id", "in", asked)
        .orderBy("path")
        .execute(),
    );
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<SideUploadAggregate | null> {
    const row = await this.db
      .selectFrom("conversation_side_upload")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    sides: SideUploadAggregate | readonly SideUploadAggregate[],
  ): Promise<void> {
    const rows = (sides instanceof SideUploadAggregate ? [sides] : sides).map(
      (side) => this.#mapper.toPersistence(side),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("conversation_side_upload")
        .values(rows)
        .onConflict((conflict) =>
          conflict.columns(["upload_id", "path"]).doUpdateSet((update) => ({
            id: update.ref("excluded.id"),
            copy_id: update.ref("excluded.copy_id"),
            hash: update.ref("excluded.hash"),
            bytes: update.ref("excluded.bytes"),
            next_seq: update.ref("excluded.next_seq"),
            sent_hash: update.ref("excluded.sent_hash"),
            state: update.ref("excluded.state"),
            created_at: update.ref("excluded.created_at"),
            updated_at: update.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(side: SideUploadAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("conversation_side_upload")
          .where("id", "=", side.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
