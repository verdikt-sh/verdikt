import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  EVENT_MONTH,
  type SessionEventRepositoryPort,
} from "@repo/core/modules/session/database/session-event/session-event.repository.port";
import {
  SESSION_DB,
  type SessionDb,
} from "@repo/core/modules/session/database/session.tables";
import { SessionEventAggregate } from "@repo/core/modules/session/domain/session-event/session-event.aggregate";
import { SessionEventMapper } from "@repo/core/modules/session/mappers/session-event.mapper";
import { sql } from "kysely";

const MONTH_ID = sql`coalesce((select session.task_id from session where session.id = session_event.session_id), ${EVENT_MONTH.withoutTask}) || ':' || substr(session_event.created_at, 1, ${EVENT_MONTH.length})`;

@Injectable()
export class SessionEventRepository implements SessionEventRepositoryPort {
  readonly #mapper = new SessionEventMapper();

  public constructor(@Inject(SESSION_DB) private readonly db: SessionDb) {}

  public async findAll(): Promise<SessionEventAggregate[]> {
    const rows = await this.db
      .selectFrom("session_event")
      .selectAll()
      .orderBy("id", "asc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<SessionEventAggregate | null> {
    const row = await this.db
      .selectFrom("session_event")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    events: SessionEventAggregate | readonly SessionEventAggregate[],
  ): Promise<void> {
    const rows = (
      events instanceof SessionEventAggregate ? [events] : events
    ).map((event) => this.#mapper.toPersistence(event));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("session_event")
        .values(rows)
        .onConflict((conflict) => conflict.column("id").doNothing())
        .execute();
    });
  }

  public async deleteBeyond(
    limit: number,
    pinnedMonths: readonly string[],
  ): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("session_event")
        .where(
          "id",
          "<",
          trx
            .selectFrom("session_event")
            .select("id")
            .orderBy("id", "desc")
            .limit(1)
            .offset(limit - 1),
        )
        .$if(pinnedMonths.length > 0, (query) =>
          query.where(
            sql<boolean>`${MONTH_ID} not in (${sql.join(pinnedMonths)})`,
          ),
        )
        .execute();
    });
  }

  public async delete(event: SessionEventAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("session_event")
          .where("id", "=", event.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
