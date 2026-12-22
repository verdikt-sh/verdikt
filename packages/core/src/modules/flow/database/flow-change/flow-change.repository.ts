import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { FlowChangeRepositoryPort } from "@repo/core/modules/flow/database/flow-change/flow-change.repository.port";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import { FlowChangeAggregate } from "@repo/core/modules/flow/domain/flow-change/flow-change.aggregate";
import { FlowChangeMapper } from "@repo/core/modules/flow/mappers/flow-change.mapper";

@Injectable()
export class FlowChangeRepository implements FlowChangeRepositoryPort {
  readonly #mapper = new FlowChangeMapper();

  public constructor(@Inject(FLOW_DB) private readonly db: FlowDb) {}

  public async findAll(): Promise<FlowChangeAggregate[]> {
    const rows = await this.db
      .selectFrom("flow_change")
      .selectAll()
      .orderBy("flow_id", "asc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<FlowChangeAggregate | null> {
    const row = await this.db
      .selectFrom("flow_change")
      .selectAll()
      .where("flow_id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    changes: FlowChangeAggregate | readonly FlowChangeAggregate[],
  ): Promise<void> {
    const rows = (
      changes instanceof FlowChangeAggregate ? [changes] : changes
    ).map((change) => this.#mapper.toPersistence(change));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("flow_change")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("flow_id").doUpdateSet((excluded) => ({
            task_id: excluded.ref("excluded.task_id"),
            session_id: excluded.ref("excluded.session_id"),
            before: excluded.ref("excluded.before"),
            created_at: excluded.ref("excluded.created_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(change: FlowChangeAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("flow_change")
          .where("flow_id", "=", change.flowId)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
