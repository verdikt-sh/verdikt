import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type {
  PickedUpTaskRepositoryPort,
  PickedUpTasksTurn,
} from "@repo/core/modules/task/database/picked-up-task/picked-up-task.repository.port";
import {
  TASK_DB,
  type TaskDb,
} from "@repo/core/modules/task/database/task.tables";
import { PickedUpTaskAggregate } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.aggregate";
import { PickedUpTaskMapper } from "@repo/core/modules/task/mappers/picked-up-task.mapper";

@Injectable()
export class PickedUpTaskRepository implements PickedUpTaskRepositoryPort {
  readonly #mapper = new PickedUpTaskMapper();

  public constructor(@Inject(TASK_DB) private readonly db: TaskDb) {}

  public async findAll(): Promise<PickedUpTaskAggregate[]> {
    const rows = await this.db
      .selectFrom("picked_up_task")
      .selectAll()
      .orderBy("created_at")
      .orderBy("task_id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<PickedUpTaskAggregate | null> {
    const row = await this.db
      .selectFrom("picked_up_task")
      .selectAll()
      .where("task_id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async findByIds(
    ids: readonly AggregateID[],
  ): Promise<PickedUpTaskAggregate[]> {
    const rows = await readList(ids, (asked) =>
      this.db
        .selectFrom("picked_up_task")
        .selectAll()
        .where("task_id", "in", asked)
        .execute(),
    );
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async save(
    tasks: PickedUpTaskAggregate | readonly PickedUpTaskAggregate[],
  ): Promise<void> {
    const rows = (tasks instanceof PickedUpTaskAggregate ? [tasks] : tasks).map(
      (task) => this.#mapper.toPersistence(task),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("picked_up_task")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("task_id").doUpdateSet((update) => ({
            org_id: update.ref("excluded.org_id"),
            member_id: update.ref("excluded.member_id"),
            member_name: update.ref("excluded.member_name"),
            title: update.ref("excluded.title"),
            repo_name: update.ref("excluded.repo_name"),
            task_folder: update.ref("excluded.task_folder"),
            member_task_state: update.ref("excluded.member_task_state"),
            state: update.ref("excluded.state"),
            put_down_at: update.ref("excluded.put_down_at"),
            updated_at: update.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  public async turnTogether(
    ids: readonly AggregateID[],
    { state, at }: PickedUpTasksTurn,
  ): Promise<PickedUpTaskAggregate[]> {
    const rows = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .updateTable("picked_up_task")
          .set({ state, updated_at: at })
          .where("task_id", "in", ids)
          .where("state", "<>", state)
          .returningAll()
          .execute(),
      );
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async delete(task: PickedUpTaskAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("picked_up_task")
          .where("task_id", "=", task.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
