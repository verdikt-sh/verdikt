import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { FlowConversationRepositoryPort } from "@repo/core/modules/flow/database/flow-conversation/flow-conversation.repository.port";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import { FlowConversationAggregate } from "@repo/core/modules/flow/domain/flow-conversation/flow-conversation.aggregate";
import { FlowConversationMapper } from "@repo/core/modules/flow/mappers/flow-conversation.mapper";

@Injectable()
export class FlowConversationRepository implements FlowConversationRepositoryPort {
  readonly #mapper = new FlowConversationMapper();

  public constructor(@Inject(FLOW_DB) private readonly db: FlowDb) {}

  public async findAll(): Promise<FlowConversationAggregate[]> {
    const rows = await this.db
      .selectFrom("flow_conversation")
      .selectAll()
      .orderBy("created_at", "desc")
      .orderBy("task_id", "desc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(
    id: AggregateID,
  ): Promise<FlowConversationAggregate | null> {
    const row = await this.db
      .selectFrom("flow_conversation")
      .selectAll()
      .where("task_id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    conversations:
      | FlowConversationAggregate
      | readonly FlowConversationAggregate[],
  ): Promise<void> {
    const rows = (
      conversations instanceof FlowConversationAggregate
        ? [conversations]
        : conversations
    ).map((conversation) => this.#mapper.toPersistence(conversation));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("flow_conversation")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("task_id").doUpdateSet({
            written_at: (excluded) => excluded.ref("excluded.written_at"),
          }),
        )
        .execute();
    });
  }

  public async delete(
    conversation: FlowConversationAggregate,
  ): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("flow_conversation")
          .where("task_id", "=", conversation.taskId)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
