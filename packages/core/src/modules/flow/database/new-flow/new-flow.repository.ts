import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import type { NewFlowRepositoryPort } from "@repo/core/modules/flow/database/new-flow/new-flow.repository.port";
import { NewFlowAggregate } from "@repo/core/modules/flow/domain/new-flow/new-flow.aggregate";
import { NewFlowMapper } from "@repo/core/modules/flow/mappers/new-flow.mapper";

@Injectable()
export class NewFlowRepository implements NewFlowRepositoryPort {
  readonly #mapper = new NewFlowMapper();

  public constructor(@Inject(FLOW_DB) private readonly db: FlowDb) {}

  public async findAll(): Promise<NewFlowAggregate[]> {
    const rows = await this.db
      .selectFrom("new_flow")
      .selectAll()
      .orderBy("flow_id", "asc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<NewFlowAggregate | null> {
    const row = await this.db
      .selectFrom("new_flow")
      .selectAll()
      .where("flow_id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    flows: NewFlowAggregate | readonly NewFlowAggregate[],
  ): Promise<void> {
    const rows = (flows instanceof NewFlowAggregate ? [flows] : flows).map(
      (flow) => this.#mapper.toPersistence(flow),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("new_flow")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("flow_id").doUpdateSet((excluded) => ({
            path: excluded.ref("excluded.path"),
            request: excluded.ref("excluded.request"),
            task_id: excluded.ref("excluded.task_id"),
            session_id: excluded.ref("excluded.session_id"),
            created_at: excluded.ref("excluded.created_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(flow: NewFlowAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("new_flow")
          .where("flow_id", "=", flow.flowId)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
