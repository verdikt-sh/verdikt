import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type {
  ClaimPortRange,
  PortRangeRepositoryPort,
} from "@repo/core/modules/port/database/port-range/port-range.repository.port";
import {
  PORT_DB,
  type PortDb,
} from "@repo/core/modules/port/database/port.tables";
import { PortRangeAggregate } from "@repo/core/modules/port/domain/port-range/port-range.aggregate";
import { PortRangeDomainService } from "@repo/core/modules/port/domain/services/port-range/port-range.domain-service";
import { PortRangeMapper } from "@repo/core/modules/port/mappers/port-range.mapper";

@Injectable()
export class PortRangeRepository implements PortRangeRepositoryPort {
  readonly #mapper = new PortRangeMapper();

  public constructor(
    @Inject(PORT_DB) private readonly db: PortDb,
    private readonly ranges: PortRangeDomainService,
  ) {}

  public async findAll(): Promise<PortRangeAggregate[]> {
    const rows = await this.db
      .selectFrom("port_range")
      .selectAll()
      .orderBy("base")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<PortRangeAggregate | null> {
    const row = await this.db
      .selectFrom("port_range")
      .selectAll()
      .where("task_id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async findByIds(
    ids: readonly AggregateID[],
  ): Promise<PortRangeAggregate[]> {
    const rows = await readList(ids, (asked) =>
      this.db
        .selectFrom("port_range")
        .selectAll()
        .where("task_id", "in", asked)
        .execute(),
    );
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async claim({
    taskId,
    at,
  }: ClaimPortRange): Promise<PortRangeAggregate | null> {
    await this.db.transaction().execute(async (trx) => {
      const taken = await trx
        .selectFrom("port_range")
        .select(["task_id", "base"])
        .execute();
      const base = taken.some((row) => row.task_id === taskId)
        ? null
        : this.ranges.lowestFree(taken.map((row) => row.base));
      if (base !== null) {
        await trx
          .insertInto("port_range")
          .values(
            this.#mapper.toPersistence(
              PortRangeAggregate.claim({ taskId, base, at }),
            ),
          )
          .onConflict((conflict) => conflict.column("task_id").doNothing())
          .execute();
      }
    });
    return this.getById(taskId);
  }

  public async save(
    ranges: PortRangeAggregate | readonly PortRangeAggregate[],
  ): Promise<void> {
    const rows = (ranges instanceof PortRangeAggregate ? [ranges] : ranges).map(
      (range) => this.#mapper.toPersistence(range),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("port_range")
        .values(rows)
        .onConflict((conflict) => conflict.column("task_id").doNothing())
        .execute();
    });
  }

  public async delete(range: PortRangeAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("port_range")
          .where("task_id", "=", range.taskId)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
