import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  PREFERENCE_DB,
  type PreferenceDb,
} from "@repo/core/modules/preference/database/preference.tables";
import type { PreferenceRepositoryPort } from "@repo/core/modules/preference/database/preference/preference.repository.port";
import { PreferenceAggregate } from "@repo/core/modules/preference/domain/preference/preference.aggregate";
import { PREFERENCE_NAMES } from "@repo/core/modules/preference/domain/preference/preference.catalog";
import { PreferenceMapper } from "@repo/core/modules/preference/mappers/preference.mapper";

@Injectable()
export class PreferenceRepository implements PreferenceRepositoryPort {
  readonly #mapper = new PreferenceMapper();

  public constructor(
    @Inject(PREFERENCE_DB) private readonly db: PreferenceDb,
  ) {}

  public async findAll(): Promise<PreferenceAggregate[]> {
    const rows = await this.db
      .selectFrom("preference")
      .selectAll()
      .where("name", "in", [...PREFERENCE_NAMES])
      .orderBy("name")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<PreferenceAggregate | null> {
    if (!PREFERENCE_NAMES.some((name) => name === id)) {
      return null;
    }
    const row = await this.db
      .selectFrom("preference")
      .selectAll()
      .where("name", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    preferences: PreferenceAggregate | readonly PreferenceAggregate[],
  ): Promise<void> {
    const saved =
      preferences instanceof PreferenceAggregate ? [preferences] : preferences;
    const defaults = saved.filter((preference) => preference.isDefault());
    const rows = saved
      .filter((preference) => !preference.isDefault())
      .map((preference) => this.#mapper.toPersistence(preference));
    if (saved.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      if (defaults.length > 0) {
        await trx
          .deleteFrom("preference")
          .where(
            "name",
            "in",
            defaults.map(({ name }) => name),
          )
          .execute();
      }
      if (rows.length === 0) {
        return;
      }
      await trx
        .insertInto("preference")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("name").doUpdateSet((update) => ({
            value: update.ref("excluded.value"),
            updated_at: update.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(preference: PreferenceAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("preference")
          .where("name", "=", preference.name)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
