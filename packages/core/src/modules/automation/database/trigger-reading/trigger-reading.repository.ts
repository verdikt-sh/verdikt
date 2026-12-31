import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  AUTOMATION_DB,
  type AutomationDb,
} from "@repo/core/modules/automation/database/automation.tables";
import { replacingTheReading } from "@repo/core/modules/automation/database/trigger-reading.tables";
import type {
  SaveStopInput,
  TriggerReadingRepositoryPort,
} from "@repo/core/modules/automation/database/trigger-reading/trigger-reading.repository.port";
import { TriggerReadingAggregate } from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.aggregate";
import { TriggerReadingMapper } from "@repo/core/modules/automation/mappers/trigger-reading.mapper";

@Injectable()
export class TriggerReadingRepository implements TriggerReadingRepositoryPort {
  readonly #mapper = new TriggerReadingMapper();

  public constructor(
    @Inject(AUTOMATION_DB) private readonly db: AutomationDb,
  ) {}

  public async findAll(): Promise<TriggerReadingAggregate[]> {
    const rows = await this.db
      .selectFrom("trigger_reading")
      .selectAll()
      .orderBy("automation_id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findOf(
    automationIds: readonly string[],
  ): Promise<TriggerReadingAggregate[]> {
    const rows = await readList(automationIds, (ids) =>
      this.db
        .selectFrom("trigger_reading")
        .selectAll()
        .where("automation_id", "in", ids)
        .execute(),
    );
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(
    id: AggregateID,
  ): Promise<TriggerReadingAggregate | null> {
    const row = await this.db
      .selectFrom("trigger_reading")
      .selectAll()
      .where("automation_id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    readings: TriggerReadingAggregate | readonly TriggerReadingAggregate[],
  ): Promise<void> {
    const saved =
      readings instanceof TriggerReadingAggregate ? [readings] : readings;
    if (saved.length === 0) {
      return;
    }
    const goingOn = saved
      .filter(({ stop }) => stop !== "burst")
      .map(({ id }) => id);
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("trigger_reading")
        .values(saved.map((reading) => this.#mapper.toPersistence(reading)))
        .$call(replacingTheReading)
        .execute();
      await trx
        .updateTable("trigger_event")
        .set({ state: "known" })
        .where("automation_id", "in", goingOn)
        .where("state", "=", "asked")
        .execute();
    });
  }

  public async saveStop(
    automationId: string,
    { stop, at }: SaveStopInput,
  ): Promise<TriggerReadingAggregate | null> {
    const row = await this.db
      .updateTable("trigger_reading")
      .set({
        stop,
        stopped_at: at,
        next_look_at: null,
        failure: null,
        failing_since: null,
        problem: null,
        told_at: null,
        tries: 0,
      })
      .where("automation_id", "=", automationId)
      .where("stop", "is", null)
      .returningAll()
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async delete(reading: TriggerReadingAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("trigger_reading")
          .where("automation_id", "=", reading.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
