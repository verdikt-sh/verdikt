import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { SkillUseUploadRepositoryPort } from "@repo/core/modules/skill-use/database/skill-use-upload/skill-use-upload.repository.port";
import {
  SKILL_USE_DB,
  type SkillUseDb,
} from "@repo/core/modules/skill-use/database/skill-use.tables";
import { SkillUseUploadAggregate } from "@repo/core/modules/skill-use/domain/skill-use-upload/skill-use-upload.aggregate";
import { SkillUseUploadMapper } from "@repo/core/modules/skill-use/mappers/skill-use-upload.mapper";

@Injectable()
export class SkillUseUploadRepository implements SkillUseUploadRepositoryPort {
  readonly #mapper = new SkillUseUploadMapper();

  public constructor(@Inject(SKILL_USE_DB) private readonly db: SkillUseDb) {}

  public async findAll(): Promise<SkillUseUploadAggregate[]> {
    const rows = await this.db
      .selectFrom("skill_use_upload")
      .selectAll()
      .orderBy("org_id", "asc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(
    id: AggregateID,
  ): Promise<SkillUseUploadAggregate | null> {
    const row = await this.db
      .selectFrom("skill_use_upload")
      .selectAll()
      .where("org_id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    uploads: SkillUseUploadAggregate | readonly SkillUseUploadAggregate[],
  ): Promise<void> {
    const rows = (
      uploads instanceof SkillUseUploadAggregate ? [uploads] : uploads
    ).map((upload) => this.#mapper.toPersistence(upload));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("skill_use_upload")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("org_id").doUpdateSet((excluded) => ({
            offset: excluded.ref("excluded.offset"),
            updated_at: excluded.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(upload: SkillUseUploadAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("skill_use_upload")
          .where("org_id", "=", upload.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
