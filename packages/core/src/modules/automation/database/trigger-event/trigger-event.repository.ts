import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  AUTOMATION_DB,
  type AutomationDb,
} from "@repo/core/modules/automation/database/automation.tables";
import type {
  FindAskedInput,
  TriggerEventRepositoryPort,
} from "@repo/core/modules/automation/database/trigger-event/trigger-event.repository.port";
import { TriggerEventAggregate } from "@repo/core/modules/automation/domain/trigger-event/trigger-event.aggregate";
import { TriggerEventMapper } from "@repo/core/modules/automation/mappers/trigger-event.mapper";

@Injectable()
export class TriggerEventRepository implements TriggerEventRepositoryPort {
  readonly #mapper = new TriggerEventMapper();

  public constructor(
    @Inject(AUTOMATION_DB) private readonly db: AutomationDb,
  ) {}

  public async findAll(): Promise<TriggerEventAggregate[]> {
    const rows = await this.db
      .selectFrom("trigger_event")
      .selectAll()
      .orderBy("at", "desc")
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findKnown(
    automationId: string,
    keys: readonly string[],
  ): Promise<TriggerEventAggregate[]> {
    const rows = await readList(keys, (some) =>
      this.db
        .selectFrom("trigger_event")
        .selectAll()
        .where("automation_id", "=", automationId)
        .where("event_key", "in", some)
        .execute(),
    );
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findOf(
    ids: readonly string[],
  ): Promise<TriggerEventAggregate[]> {
    const rows = await readList(ids, (some) =>
      this.db
        .selectFrom("trigger_event")
        .selectAll()
        .where("id", "in", some)
        .execute(),
    );
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findNextQueuedOf(
    automationIds: readonly string[],
  ): Promise<TriggerEventAggregate[]> {
    const rows = await readList(automationIds, (ids) =>
      this.db
        .selectFrom("automation")
        .innerJoin("trigger_event", (join) =>
          join.on("trigger_event.id", "=", (next) =>
            next
              .selectFrom("automation_occurrence as run")
              .innerJoin("trigger_event as event", "event.id", "run.event_id")
              .select("event.id")
              .whereRef("run.automation_id", "=", "automation.id")
              .where("run.state", "=", "queued")
              .orderBy("event.at")
              .orderBy("run.id")
              .limit(1),
          ),
        )
        .selectAll("trigger_event")
        .where("automation.id", "in", ids)
        .execute(),
    );
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findAsked(
    automationId: string,
    { limit }: FindAskedInput,
  ): Promise<TriggerEventAggregate[]> {
    const rows = await this.db
      .selectFrom("trigger_event")
      .selectAll()
      .where("automation_id", "=", automationId)
      .where("state", "=", "asked")
      .orderBy("at", "desc")
      .orderBy("id", "desc")
      .$if(limit !== null, (query) => query.limit(limit ?? 0))
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<TriggerEventAggregate | null> {
    const row = await this.db
      .selectFrom("trigger_event")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    events: TriggerEventAggregate | readonly TriggerEventAggregate[],
  ): Promise<void> {
    const rows = (
      events instanceof TriggerEventAggregate ? [events] : events
    ).map((event) => this.#mapper.toPersistence(event));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("trigger_event")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("id").doUpdateSet((update) => ({
            state: update.ref("excluded.state"),
            last_seen_at: update.ref("excluded.last_seen_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(event: TriggerEventAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("trigger_event")
          .where("id", "=", event.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
