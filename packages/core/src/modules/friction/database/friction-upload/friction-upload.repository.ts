import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { FrictionUploadRepositoryPort } from "@repo/core/modules/friction/database/friction-upload/friction-upload.repository.port";
import {
  FRICTION_DB,
  type FrictionDb,
} from "@repo/core/modules/friction/database/friction.tables";
import { FrictionUploadAggregate } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.aggregate";
import type { FrictionMember } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.types";
import { FrictionUploadMapper } from "@repo/core/modules/friction/mappers/friction-upload.mapper";

@Injectable()
export class FrictionUploadRepository implements FrictionUploadRepositoryPort {
  readonly #mapper = new FrictionUploadMapper();

  public constructor(@Inject(FRICTION_DB) private readonly db: FrictionDb) {}

  public async findAll(): Promise<FrictionUploadAggregate[]> {
    const rows = await this.db
      .selectFrom("friction_upload")
      .selectAll()
      .orderBy("created_at")
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(
    id: AggregateID,
  ): Promise<FrictionUploadAggregate | null> {
    const row = await this.db
      .selectFrom("friction_upload")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async findOfMember({
    orgId,
    owner,
  }: FrictionMember): Promise<FrictionUploadAggregate | null> {
    const row = await this.db
      .selectFrom("friction_upload")
      .selectAll()
      .where("org_id", "=", orgId)
      .where("owner", "=", owner)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    uploads: FrictionUploadAggregate | readonly FrictionUploadAggregate[],
  ): Promise<void> {
    const rows = (
      uploads instanceof FrictionUploadAggregate ? [uploads] : uploads
    ).map((upload) => this.#mapper.toPersistence(upload));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("friction_upload")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("id").doUpdateSet((update) => ({
            offset: update.ref("excluded.offset"),
            updated_at: update.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(upload: FrictionUploadAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("friction_upload")
          .where("id", "=", upload.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
