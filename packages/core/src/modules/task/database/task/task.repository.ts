import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  TASK_DB,
  type TaskDb,
} from "@repo/core/modules/task/database/task.tables";
import type {
  TaskRepositoryPort,
  TaskReturn,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { TaskSavedEvent } from "@repo/core/modules/task/domain/task/task-saved.event";
import { TaskAggregate } from "@repo/core/modules/task/domain/task/task.aggregate";
import { TaskMapper } from "@repo/core/modules/task/mappers/task.mapper";
import { sql } from "kysely";

const ROWS_AT_ONCE = 500;

@Injectable()
export class TaskRepository implements TaskRepositoryPort {
  readonly #mapper = new TaskMapper();

  public constructor(
    @Inject(TASK_DB) private readonly db: TaskDb,
    private readonly events: EventBus,
  ) {}

  public async findAll(): Promise<TaskAggregate[]> {
    const rows = await this.db
      .selectFrom("task")
      .selectAll()
      .where("deleted_at", "is", null)
      .where("archived_at", "is", null)
      .orderBy("position")
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findArchived(): Promise<TaskAggregate[]> {
    const rows = await this.db
      .selectFrom("task")
      .selectAll()
      .where("deleted_at", "is", null)
      .where("archived_at", "is not", null)
      .orderBy("archived_at", "desc")
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<TaskAggregate | null> {
    const row = await this.db
      .selectFrom("task")
      .selectAll()
      .where("id", "=", id)
      .where("deleted_at", "is", null)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    tasks: TaskAggregate | readonly TaskAggregate[],
  ): Promise<void> {
    const rows = (tasks instanceof TaskAggregate ? [tasks] : tasks).map(
      (task) => this.#mapper.toPersistence(task),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      for (let start = 0; start < rows.length; start += ROWS_AT_ONCE) {
        const written = rows.slice(start, start + ROWS_AT_ONCE);
        await trx
          .insertInto("task")
          .values(written)
          .onConflict((conflict) =>
            conflict.column("id").doUpdateSet((update) => ({
              visibility: update.ref("excluded.visibility"),
              updated_at: update.ref("excluded.updated_at"),
              deleted_at: update.ref("excluded.deleted_at"),
              title: update.ref("excluded.title"),
              repo_name: update.ref("excluded.repo_name"),
              branch: update.ref("excluded.branch"),
              position: update.ref("excluded.position"),
              state: update.ref("excluded.state"),
              pinned: update.ref("excluded.pinned"),
              archived_at: update.ref("excluded.archived_at"),
              archived_documents: update.ref("excluded.archived_documents"),
            })),
          )
          .execute();
        await trx
          .insertInto("task_outbox")
          .columns(["org_id", "task_id", "revision"])
          .expression(
            trx
              .selectFrom("task")
              .innerJoin(
                "task_outbox_target",
                "task_outbox_target.org_id",
                "task.org_id",
              )
              .select([
                "task_outbox_target.org_id",
                "task.id",
                sql.lit(1).as("revision"),
              ])
              .where(
                "task.id",
                "in",
                written.map((row) => row.id),
              ),
          )
          .onConflict((conflict) =>
            conflict.columns(["org_id", "task_id"]).doUpdateSet({
              revision: sql`task_outbox.revision + 1`,
            }),
          )
          .execute();
      }
    });
    this.announce(rows.map((row) => row.id));
  }

  public async applyRemote(tasks: readonly TaskAggregate[]): Promise<void> {
    if (tasks.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      for (const task of tasks) {
        const row = this.#mapper.toPersistence(task);
        await trx
          .updateTable("task")
          .set({
            visibility: row.visibility,
            updated_at: row.updated_at,
            deleted_at: row.deleted_at,
            title: row.title,
            repo_name: row.repo_name,
            branch: row.branch,
            position: row.position,
            state: row.state,
            pinned: row.pinned,
            archived_at: row.archived_at,
            archived_documents: row.archived_documents,
          })
          .where("id", "=", task.id)
          .where("org_id", "=", task.orgId)
          .where("updated_at", "<>", task.updatedAt)
          .where((where) =>
            where.not(
              where.exists(
                where
                  .selectFrom("task_outbox")
                  .select("task_outbox.task_id")
                  .whereRef("task_outbox.task_id", "=", "task.id"),
              ),
            ),
          )
          .execute();
      }
    });
  }

  public async moveToOrganisation(task: TaskAggregate): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .updateTable("task")
        .set({
          org_id: task.orgId,
          owner: task.owner,
          updated_at: task.updatedAt,
        })
        .where("id", "=", task.id)
        .execute();
      await trx
        .insertInto("task_outbox")
        .columns(["org_id", "task_id", "revision"])
        .expression(
          trx
            .selectFrom("task_outbox_target")
            .select([
              "org_id",
              sql<string>`${task.id}`.as("task_id"),
              sql.lit(1).as("revision"),
            ])
            .where("org_id", "=", task.orgId),
        )
        .onConflict((conflict) =>
          conflict.columns(["org_id", "task_id"]).doUpdateSet({
            revision: sql`task_outbox.revision + 1`,
          }),
        )
        .execute();
    });
    this.announce([task.id]);
  }

  public async returnToPersonal({
    orgId,
    taskIds,
    to,
  }: TaskReturn): Promise<void> {
    if (taskIds?.length === 0) {
      return;
    }
    const returned = await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("task_outbox")
        .where("org_id", "=", orgId)
        .$if(taskIds !== null, (query) =>
          query.where("task_id", "in", taskIds ?? []),
        )
        .execute();
      return trx
        .updateTable("task")
        .set({ org_id: to.orgId, owner: to.owner })
        .where("org_id", "=", orgId)
        .$if(taskIds !== null, (query) =>
          query.where("id", "in", taskIds ?? []),
        )
        .returning("id")
        .execute();
    });
    this.announce(returned.map(({ id }) => id));
  }

  public async delete(task: TaskAggregate): Promise<boolean> {
    if (task.deletedAt === null) {
      throw new ArgumentInvalidException(
        `task ${task.id} must be deleted before its repository deletes it`,
      );
    }
    const written = { deleted_at: task.deletedAt, updated_at: task.updatedAt };
    const result = await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("task_outbox")
        .columns(["org_id", "task_id", "revision"])
        .expression(
          trx
            .selectFrom("task_outbox_target")
            .select([
              "org_id",
              sql<string>`${task.id}`.as("task_id"),
              sql.lit(1).as("revision"),
            ])
            .where("org_id", "=", task.orgId)
            .where((where) =>
              where.exists(
                where
                  .selectFrom("task")
                  .select("id")
                  .where("id", "=", task.id)
                  .where("deleted_at", "is", null),
              ),
            ),
        )
        .onConflict((conflict) =>
          conflict.columns(["org_id", "task_id"]).doUpdateSet({
            revision: sql`task_outbox.revision + 1`,
          }),
        )
        .execute();
      return trx
        .updateTable("task")
        .set(written)
        .where("id", "=", task.id)
        .where("deleted_at", "is", null)
        .executeTakeFirst();
    });
    const deleted = result.numUpdatedRows > 0n;
    if (deleted) {
      this.announce([task.id]);
    }
    return deleted;
  }

  private announce(ids: readonly string[]): void {
    this.events.publishAll(ids.map((id) => new TaskSavedEvent(id)));
  }
}
