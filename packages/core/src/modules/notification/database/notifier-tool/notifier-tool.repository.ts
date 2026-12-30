import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  NOTIFICATION_DB,
  type NotificationDb,
} from "@repo/core/modules/notification/database/notification.tables";
import type { NotifierToolRepositoryPort } from "@repo/core/modules/notification/database/notifier-tool/notifier-tool.repository.port";
import { NotifierToolAggregate } from "@repo/core/modules/notification/domain/notifier-tool/notifier-tool.aggregate";
import { NotifierToolMapper } from "@repo/core/modules/notification/mappers/notifier-tool.mapper";

@Injectable()
export class NotifierToolRepository implements NotifierToolRepositoryPort {
  readonly #mapper = new NotifierToolMapper();

  public constructor(
    @Inject(NOTIFICATION_DB) private readonly db: NotificationDb,
  ) {}

  public async findAll(): Promise<NotifierToolAggregate[]> {
    const rows = await this.db
      .selectFrom("notifier_tool")
      .selectAll()
      .orderBy("created_at", "asc")
      .orderBy("name", "asc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(
    name: AggregateID,
  ): Promise<NotifierToolAggregate | null> {
    const row = await this.db
      .selectFrom("notifier_tool")
      .selectAll()
      .where("name", "=", name)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    tools: NotifierToolAggregate | readonly NotifierToolAggregate[],
  ): Promise<void> {
    const rows = (tools instanceof NotifierToolAggregate ? [tools] : tools).map(
      (tool) => this.#mapper.toPersistence(tool),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("notifier_tool")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("name").doUpdateSet((excluded) => ({
            sends: excluded.ref("excluded.sends"),
            answers: excluded.ref("excluded.answers"),
            replies: excluded.ref("excluded.replies"),
            muted_repos: excluded.ref("excluded.muted_repos"),
            events: excluded.ref("excluded.events"),
            updated_at: excluded.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(tool: NotifierToolAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("notifier_tool")
          .where("name", "=", tool.name)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
