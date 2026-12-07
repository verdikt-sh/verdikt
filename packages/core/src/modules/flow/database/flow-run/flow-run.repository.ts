import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { FlowRunRepositoryPort } from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowRunMapper } from "@repo/core/modules/flow/mappers/flow-run.mapper";

@Injectable()
export class FlowRunRepository implements FlowRunRepositoryPort {
  readonly #mapper = new FlowRunMapper();

  public constructor(@Inject(FLOW_DB) private readonly db: FlowDb) {}

  public async findAll(): Promise<FlowRunAggregate[]> {
    const rows = await this.db
      .selectFrom("flow_run")
      .selectAll()
      .orderBy("created_at")
      .orderBy("session_id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<FlowRunAggregate | null> {
    const row = await this.db
      .selectFrom("flow_run")
      .selectAll()
      .where("session_id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    runs: FlowRunAggregate | readonly FlowRunAggregate[],
  ): Promise<void> {
    const rows = (runs instanceof FlowRunAggregate ? [runs] : runs).map((run) =>
      this.#mapper.toPersistence(run),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("flow_run")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("session_id").doUpdateSet((update) => ({
            step_index: update.ref("excluded.step_index"),
            next_session_id: update.ref("excluded.next_session_id"),
            updated_at: update.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(run: FlowRunAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("flow_run")
          .where("session_id", "=", run.sessionId)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
