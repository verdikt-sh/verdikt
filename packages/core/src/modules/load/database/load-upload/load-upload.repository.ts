import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { LoadUploadRepositoryPort } from "@repo/core/modules/load/database/load-upload/load-upload.repository.port";
import {
  LOAD_DB,
  type LoadDb,
} from "@repo/core/modules/load/database/load.tables";
import { LoadUploadAggregate } from "@repo/core/modules/load/domain/load-upload/load-upload.aggregate";
import { LoadUploadMapper } from "@repo/core/modules/load/mappers/load-upload.mapper";

@Injectable()
export class LoadUploadRepository implements LoadUploadRepositoryPort {
  readonly #mapper = new LoadUploadMapper();

  public constructor(@Inject(LOAD_DB) private readonly db: LoadDb) {}

  public async findAll(): Promise<LoadUploadAggregate[]> {
    const rows = await this.db
      .selectFrom("load_upload")
      .selectAll()
      .orderBy("organisation_id")
      .orderBy("member_id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<LoadUploadAggregate | null> {
    const membership = LoadUploadAggregate.membershipOf(id);
    if (membership === null) {
      return null;
    }
    const row = await this.db
      .selectFrom("load_upload")
      .selectAll()
      .where("organisation_id", "=", membership.organisationId)
      .where("member_id", "=", membership.memberId)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    uploads: LoadUploadAggregate | readonly LoadUploadAggregate[],
  ): Promise<void> {
    const rows = (
      uploads instanceof LoadUploadAggregate ? [uploads] : uploads
    ).map((upload) => this.#mapper.toPersistence(upload));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("load_upload")
        .values(rows)
        .onConflict((conflict) =>
          conflict
            .columns(["organisation_id", "member_id"])
            .doUpdateSet((update) => ({
              sent_through: update.ref("excluded.sent_through"),
              sent_subject: update.ref("excluded.sent_subject"),
              sent_subject_id: update.ref("excluded.sent_subject_id"),
              sent_part: update.ref("excluded.sent_part"),
            })),
        )
        .execute();
    });
  }

  public async delete(upload: LoadUploadAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("load_upload")
          .where("organisation_id", "=", upload.organisationId)
          .where("member_id", "=", upload.memberId)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
