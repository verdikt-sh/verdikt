import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  CONVERSATION_UPLOAD_DB,
  type ConversationUploadDb,
} from "@repo/core/modules/conversation-upload/database/conversation-upload.tables";
import type { MaskedPlacesRepositoryPort } from "@repo/core/modules/conversation-upload/database/masked-places/masked-places.repository.port";
import { MaskedPlacesAggregate } from "@repo/core/modules/conversation-upload/domain/masked-places/masked-places.aggregate";
import { MaskedPlacesMapper } from "@repo/core/modules/conversation-upload/mappers/masked-places.mapper";

@Injectable()
export class MaskedPlacesRepository implements MaskedPlacesRepositoryPort {
  readonly #mapper = new MaskedPlacesMapper();

  public constructor(
    @Inject(CONVERSATION_UPLOAD_DB) private readonly db: ConversationUploadDb,
  ) {}

  public async findAll(): Promise<MaskedPlacesAggregate[]> {
    const rows = await this.db
      .selectFrom("conversation_masked_places")
      .selectAll()
      .orderBy("conversation_id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<MaskedPlacesAggregate | null> {
    const row = await this.db
      .selectFrom("conversation_masked_places")
      .selectAll()
      .where("conversation_id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    places: MaskedPlacesAggregate | readonly MaskedPlacesAggregate[],
  ): Promise<void> {
    const rows = (
      places instanceof MaskedPlacesAggregate ? [places] : places
    ).map((each) => this.#mapper.toPersistence(each));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("conversation_masked_places")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("conversation_id").doUpdateSet((update) => ({
            places_json: update.ref("excluded.places_json"),
            updated_at: update.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  public async delete({ id }: MaskedPlacesAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("conversation_masked_places")
          .where("conversation_id", "=", id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
