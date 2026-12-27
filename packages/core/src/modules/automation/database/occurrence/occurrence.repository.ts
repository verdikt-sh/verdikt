import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  AUTOMATION_DB,
  type AutomationDb,
} from "@repo/core/modules/automation/database/automation.tables";
import type {
  OccurrencePageInput,
  OccurrenceRepositoryPort,
  ScheduledRangeInput,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import { OccurrenceMapper } from "@repo/core/modules/automation/mappers/occurrence.mapper";

@Injectable()
export class OccurrenceRepository implements OccurrenceRepositoryPort {
  readonly #mapper = new OccurrenceMapper();

  public constructor(
    @Inject(AUTOMATION_DB) private readonly db: AutomationDb,
  ) {}

  public async findAll(): Promise<OccurrenceAggregate[]> {
    const rows = await this.db
      .selectFrom("automation_occurrence")
      .selectAll()
      .orderBy("named_at", "desc")
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<OccurrenceAggregate | null> {
    const row = await this.db
      .selectFrom("automation_occurrence")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async findStarting(): Promise<OccurrenceAggregate[]> {
    const rows = await this.db
      .selectFrom("automation_occurrence")
      .selectAll()
      .where("state", "=", "starting")
      .orderBy("created_at")
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findUnsettled(): Promise<OccurrenceAggregate[]> {
    const rows = await this.db
      .selectFrom("automation_occurrence")
      .selectAll()
      .where("state", "=", "started")
      .where("result", "is", null)
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findOfTasks(
    taskIds: readonly string[],
  ): Promise<OccurrenceAggregate[]> {
    const rows = await readList(taskIds, (ids) =>
      this.db
        .selectFrom("automation_occurrence")
        .selectAll()
        .where("task_id", "in", ids)
        .execute(),
    );
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findHeldOf(
    automationId: string,
  ): Promise<OccurrenceAggregate[]> {
    const rows = await this.db
      .selectFrom("automation_occurrence")
      .selectAll()
      .where("automation_id", "=", automationId)
      .where("state", "=", "held")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findUnsettledOf(
    automationId: string,
  ): Promise<OccurrenceAggregate[]> {
    const rows = await this.db
      .selectFrom("automation_occurrence")
      .selectAll()
      .where("automation_id", "=", automationId)
      .where("state", "=", "started")
      .where("result", "is", null)
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findNotStarted(): Promise<OccurrenceAggregate[]> {
    const rows = await this.db
      .selectFrom("automation_occurrence")
      .selectAll()
      .where("state", "in", ["starting", "held"])
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findLastScheduled(
    automationId: string,
    { after, until }: ScheduledRangeInput,
  ): Promise<OccurrenceAggregate | null> {
    const row = await this.db
      .selectFrom("automation_occurrence")
      .selectAll()
      .where("automation_id", "=", automationId)
      .where("scheduled_for", ">", after)
      .where("scheduled_for", "<=", until)
      .orderBy("scheduled_for", "desc")
      .limit(1)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async findLastTried({
    id,
    automationId,
    namedAt,
  }: OccurrenceAggregate): Promise<OccurrenceAggregate | null> {
    const row = await this.db
      .selectFrom("automation_occurrence")
      .selectAll()
      .where("automation_id", "=", automationId)
      .where("id", "!=", id)
      .where("named_at", "<=", namedAt)
      .where((where) =>
        where.or([
          where("state", "=", "started"),
          where("hold", "is not", null),
        ]),
      )
      .orderBy("named_at", "desc")
      .orderBy("id")
      .limit(1)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async findLastOfEach(): Promise<OccurrenceAggregate[]> {
    const rows = await this.db
      .selectFrom("automation")
      .innerJoin("automation_occurrence", (join) =>
        join.on("automation_occurrence.id", "=", (last) =>
          last
            .selectFrom("automation_occurrence as later")
            .select("later.id")
            .whereRef("later.automation_id", "=", "automation.id")
            .orderBy("later.named_at", "desc")
            .orderBy("later.id")
            .limit(1),
        ),
      )
      .selectAll("automation_occurrence")
      .where("automation.deleted_at", "is", null)
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findPage(
    automationId: string,
    { after, limit }: OccurrencePageInput,
  ): Promise<OccurrenceAggregate[]> {
    const rows = await this.db
      .selectFrom("automation_occurrence")
      .selectAll()
      .where("automation_id", "=", automationId)
      .$if(after !== null, (query) =>
        query.where((where) =>
          after === null
            ? where.lit(true)
            : where.and([
                where("named_at", "<=", after.namedAt),
                where.or([
                  where("named_at", "<", after.namedAt),
                  where("id", ">", after.id),
                ]),
              ]),
        ),
      )
      .orderBy("named_at", "desc")
      .orderBy("id")
      .limit(limit)
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async save(
    occurrences: OccurrenceAggregate | readonly OccurrenceAggregate[],
  ): Promise<void> {
    const rows = (
      occurrences instanceof OccurrenceAggregate ? [occurrences] : occurrences
    ).map((occurrence) => this.#mapper.toPersistence(occurrence));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("automation_occurrence")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("id").doUpdateSet((update) => ({
            state: update.ref("excluded.state"),
            reason: update.ref("excluded.reason"),
            late_reason: update.ref("excluded.late_reason"),
            missed_count: update.ref("excluded.missed_count"),
            missed_to: update.ref("excluded.missed_to"),
            task_id: update.ref("excluded.task_id"),
            approved: update.ref("excluded.approved"),
            hold: update.ref("excluded.hold"),
            started_at: update.ref("excluded.started_at"),
            result: update.ref("excluded.result"),
            ended_at: update.ref("excluded.ended_at"),
            failed_step: update.ref("excluded.failed_step"),
            failed_step_name: update.ref("excluded.failed_step_name"),
            updated_at: update.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(occurrence: OccurrenceAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("automation_occurrence")
          .where("id", "=", occurrence.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
