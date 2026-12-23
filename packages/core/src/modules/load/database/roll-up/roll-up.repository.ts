import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  LOAD_DB,
  type LoadDb,
} from "@repo/core/modules/load/database/load.tables";
import type {
  RollUpRepositoryPort,
  RollUpsAfter,
} from "@repo/core/modules/load/database/roll-up/roll-up.repository.port";
import { LoadGroupVO } from "@repo/core/modules/load/domain/load-group/load-group.vo";
import { RollUpAggregate } from "@repo/core/modules/load/domain/roll-up/roll-up.aggregate";
import { RollUpMapper } from "@repo/core/modules/load/mappers/roll-up.mapper";

@Injectable()
export class RollUpRepository implements RollUpRepositoryPort {
  readonly #mapper = new RollUpMapper();

  public constructor(@Inject(LOAD_DB) private readonly db: LoadDb) {}

  public async findAll(): Promise<RollUpAggregate[]> {
    const rows = await this.db
      .selectFrom("load_hour")
      .selectAll()
      .orderBy("hour")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<RollUpAggregate | null> {
    const key = LoadGroupVO.ofTimedKey(id);
    if (key === null) {
      return null;
    }
    const row = await this.db
      .selectFrom("load_hour")
      .selectAll()
      .where("hour", "=", key.at)
      .where("subject", "=", key.group.stored.subject)
      .where("subject_id", "=", key.group.stored.subjectId)
      .where("part", "=", key.group.stored.part)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async findLatestBefore(before: Date): Promise<RollUpAggregate | null> {
    const row = await this.db
      .selectFrom("load_hour")
      .selectAll()
      .where("hour", "<", before)
      .orderBy("hour", "desc")
      .limit(1)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async findAfter({
    after,
    before,
    limit,
  }: RollUpsAfter): Promise<RollUpAggregate[]> {
    const { hour, group } = after;
    const query = this.db
      .selectFrom("load_hour")
      .selectAll()
      .where((eb) =>
        group === null
          ? eb("hour", ">", hour)
          : eb.or([
              eb("hour", ">", hour),
              eb.and([
                eb("hour", "=", hour),
                eb.or([
                  eb("subject", ">", group.subject),
                  eb.and([
                    eb("subject", "=", group.subject),
                    eb.or([
                      eb("subject_id", ">", group.subjectId),
                      eb.and([
                        eb("subject_id", "=", group.subjectId),
                        eb("part", ">", group.part),
                      ]),
                    ]),
                  ]),
                ]),
              ]),
            ]),
      )
      .where("hour", "<", before)
      .orderBy("hour")
      .orderBy("subject")
      .orderBy("subject_id")
      .orderBy("part");
    const rows = await (limit === null ? query : query.limit(limit)).execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async save(
    rollUps: RollUpAggregate | readonly RollUpAggregate[],
  ): Promise<void> {
    const rows = (rollUps instanceof RollUpAggregate ? [rollUps] : rollUps).map(
      (rollUp) => this.#mapper.toPersistence(rollUp),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("load_hour")
        .values(rows)
        .onConflict((conflict) =>
          conflict
            .columns(["hour", "subject", "subject_id", "part"])
            .doUpdateSet((update) => ({
              minutes: update.ref("excluded.minutes"),
              cpu_median: update.ref("excluded.cpu_median"),
              cpu_peak: update.ref("excluded.cpu_peak"),
              memory_median: update.ref("excluded.memory_median"),
              memory_peak: update.ref("excluded.memory_peak"),
            })),
        )
        .execute();
    });
  }

  public async delete(rollUp: RollUpAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("load_hour")
          .where("hour", "=", rollUp.hour)
          .where("subject", "=", rollUp.group.subject)
          .where("subject_id", "=", rollUp.group.subjectId)
          .where("part", "=", rollUp.group.part)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }

  public async deleteBefore(before: Date): Promise<void> {
    await this.db.deleteFrom("load_hour").where("hour", "<", before).execute();
  }
}
