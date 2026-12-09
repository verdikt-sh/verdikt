import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { LoadMinuteRepositoryPort } from "@repo/core/modules/load/database/load-minute/load-minute.repository.port";
import {
  LOAD_DB,
  type LoadDb,
} from "@repo/core/modules/load/database/load.tables";
import { LoadGroupVO } from "@repo/core/modules/load/domain/load-group/load-group.vo";
import { LoadMinuteAggregate } from "@repo/core/modules/load/domain/load-minute/load-minute.aggregate";
import { LoadMinuteMapper } from "@repo/core/modules/load/mappers/load-minute.mapper";

@Injectable()
export class LoadMinuteRepository implements LoadMinuteRepositoryPort {
  readonly #mapper = new LoadMinuteMapper();

  public constructor(@Inject(LOAD_DB) private readonly db: LoadDb) {}

  public async findAll(): Promise<LoadMinuteAggregate[]> {
    const rows = await this.db
      .selectFrom("load_minute")
      .selectAll()
      .orderBy("minute")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<LoadMinuteAggregate | null> {
    const key = LoadGroupVO.ofTimedKey(id);
    if (key === null) {
      return null;
    }
    const row = await this.db
      .selectFrom("load_minute")
      .selectAll()
      .where("minute", "=", key.at)
      .where("subject", "=", key.group.stored.subject)
      .where("subject_id", "=", key.group.stored.subjectId)
      .where("part", "=", key.group.stored.part)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async findInMinutes(
    minutes: readonly Date[],
  ): Promise<LoadMinuteAggregate[]> {
    if (minutes.length === 0) {
      return [];
    }
    const rows = await this.db
      .selectFrom("load_minute")
      .selectAll()
      .where("minute", "in", [...minutes])
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findBetween(
    from: Date,
    before: Date,
  ): Promise<LoadMinuteAggregate[]> {
    const rows = await this.db
      .selectFrom("load_minute")
      .selectAll()
      .where("minute", ">=", from)
      .where("minute", "<", before)
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async save(
    minutes: LoadMinuteAggregate | readonly LoadMinuteAggregate[],
  ): Promise<void> {
    const rows = (
      minutes instanceof LoadMinuteAggregate ? [minutes] : minutes
    ).map((minute) => this.#mapper.toPersistence(minute));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("load_minute")
        .values(rows)
        .onConflict((conflict) =>
          conflict
            .columns(["minute", "subject", "subject_id", "part"])
            .doUpdateSet((update) => ({
              samples: update.ref("excluded.samples"),
              cpu_median: update.ref("excluded.cpu_median"),
              cpu_peak: update.ref("excluded.cpu_peak"),
              memory_median: update.ref("excluded.memory_median"),
              memory_peak: update.ref("excluded.memory_peak"),
            })),
        )
        .execute();
    });
  }

  public async delete(minute: LoadMinuteAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("load_minute")
          .where("minute", "=", minute.minute)
          .where("subject", "=", minute.group.subject)
          .where("subject_id", "=", minute.group.subjectId)
          .where("part", "=", minute.group.part)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }

  public async deleteBefore(before: Date): Promise<void> {
    await this.db
      .deleteFrom("load_minute")
      .where("minute", "<", before)
      .execute();
  }
}
