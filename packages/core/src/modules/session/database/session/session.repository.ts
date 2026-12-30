import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  SESSION_DB,
  type SessionDb,
} from "@repo/core/modules/session/database/session.tables";
import type { SessionRepositoryPort } from "@repo/core/modules/session/database/session/session.repository.port";
import { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import { BUSY_STATUSES } from "@repo/core/modules/session/domain/session/session.types";
import { SessionMapper } from "@repo/core/modules/session/mappers/session.mapper";

@Injectable()
export class SessionRepository implements SessionRepositoryPort {
  readonly #mapper = new SessionMapper();

  public constructor(@Inject(SESSION_DB) private readonly db: SessionDb) {}

  public async findAll(): Promise<SessionAggregate[]> {
    const rows = await this.db
      .selectFrom("session")
      .selectAll()
      .orderBy("created_at", "desc")
      .orderBy("id", "desc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findByTasks(
    taskIds: readonly string[],
  ): Promise<SessionAggregate[]> {
    if (taskIds.length === 0) {
      return [];
    }
    const rows = await this.db
      .selectFrom("session")
      .selectAll()
      .where("task_id", "in", [...taskIds])
      .where("archived_at", "is", null)
      .orderBy("created_at", "desc")
      .orderBy("id", "desc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findEveryByTasks(
    taskIds: readonly string[],
  ): Promise<SessionAggregate[]> {
    if (taskIds.length === 0) {
      return [];
    }
    const rows = await this.db
      .selectFrom("session")
      .selectAll()
      .where("task_id", "in", [...taskIds])
      .orderBy("created_at", "desc")
      .orderBy("id", "desc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findByIds(
    ids: readonly AggregateID[],
  ): Promise<SessionAggregate[]> {
    const rows = await readList(ids, (asked) =>
      this.db
        .selectFrom("session")
        .selectAll()
        .where("id", "in", asked)
        .execute(),
    );
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findByConversations(
    conversationIds: readonly string[],
  ): Promise<SessionAggregate[]> {
    const rows = await readList(conversationIds, (asked) =>
      this.db
        .selectFrom("session")
        .selectAll()
        .where("conversation_id", "in", asked)
        .execute(),
    );
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findArchived(): Promise<SessionAggregate[]> {
    const rows = await this.db
      .selectFrom("session")
      .selectAll()
      .where("archived_at", "is not", null)
      .orderBy("archived_at", "desc")
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findNeverStarted(): Promise<SessionAggregate[]> {
    const rows = await this.db
      .selectFrom("session")
      .selectAll()
      .where("started", "=", false)
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<SessionAggregate | null> {
    const row = await this.db
      .selectFrom("session")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    sessions: SessionAggregate | readonly SessionAggregate[],
  ): Promise<void> {
    const rows = (
      sessions instanceof SessionAggregate ? [sessions] : sessions
    ).map((session) => this.#mapper.toPersistence(session));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("session")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("id").doUpdateSet((update) => ({
            conversation_id: update.ref("excluded.conversation_id"),
            resumed_conversation_id: update.ref(
              "excluded.resumed_conversation_id",
            ),
            agent: update.ref("excluded.agent"),
            title: update.ref("excluded.title"),
            state: update.ref("excluded.state"),
            status: update.ref("excluded.status"),
            marked_unread: update.ref("excluded.marked_unread"),
            started: update.ref("excluded.started"),
            conversation_file: update.ref("excluded.conversation_file"),
            model: update.ref("excluded.model"),
            effort: update.ref("excluded.effort"),
            pending_prompt: update.ref("excluded.pending_prompt"),
            step_instruction: update.ref("excluded.step_instruction"),
            step_index: update.ref("excluded.step_index"),
            step_env_json: update.ref("excluded.step_env_json"),
            archived_at: update.ref("excluded.archived_at"),
            last_active_at: update.ref("excluded.last_active_at"),
            first_started_at: update.ref("excluded.first_started_at"),
            updated_at: update.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  public async turnEveryOff(at: Date): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .updateTable("session")
        .set({ state: "off", updated_at: at })
        .where("state", "=", "on")
        .execute();
      await trx
        .updateTable("session")
        .set({ status: "idle", updated_at: at })
        .where("status", "in", BUSY_STATUSES)
        .execute();
    });
  }

  public async delete(session: SessionAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("session")
          .where("id", "=", session.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
