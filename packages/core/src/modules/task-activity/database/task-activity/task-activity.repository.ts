import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  TASK_ACTIVITY_DB,
  type TaskActivityDb,
} from "@repo/core/modules/task-activity/database/task-activity.tables";
import type { TaskActivityRepositoryPort } from "@repo/core/modules/task-activity/database/task-activity/task-activity.repository.port";
import { TaskActivityAggregate } from "@repo/core/modules/task-activity/domain/task-activity/task-activity.aggregate";
import { TaskActivityMapper } from "@repo/core/modules/task-activity/mappers/task-activity.mapper";
import {
  type InsertQueryBuilder,
  type InsertResult,
  type Kysely,
  sql,
} from "kysely";

const ROWS_AT_ONCE = 500;

type ActivityTables =
  TaskActivityDb extends Kysely<infer Tables> ? Tables : never;

function enqueued(taskIds: readonly string[], { alive } = { alive: false }) {
  return (
    insert: InsertQueryBuilder<
      ActivityTables,
      "task_activity_outbox",
      InsertResult
    >,
  ) =>
    insert
      .columns(["org_id", "task_id", "revision"])
      .expression((builder) =>
        builder
          .selectFrom("task_activity")
          .innerJoin(
            "task_activity_outbox_target",
            "task_activity_outbox_target.org_id",
            "task_activity.org_id",
          )
          .select([
            "task_activity_outbox_target.org_id",
            "task_activity.id",
            sql.lit(1).as("revision"),
          ])
          .where("task_activity.id", "in", taskIds)
          .$if(alive, (query) =>
            query.where("task_activity.deleted_at", "is", null),
          ),
      )
      .onConflict((conflict) =>
        conflict.columns(["org_id", "task_id"]).doUpdateSet({
          revision: sql`task_activity_outbox.revision + 1`,
        }),
      );
}

@Injectable()
export class TaskActivityRepository implements TaskActivityRepositoryPort {
  readonly #mapper = new TaskActivityMapper();

  public constructor(
    @Inject(TASK_ACTIVITY_DB) private readonly db: TaskActivityDb,
  ) {}

  public async findAll(): Promise<TaskActivityAggregate[]> {
    const rows = await this.db
      .selectFrom("task_activity")
      .selectAll()
      .orderBy("id", "asc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<TaskActivityAggregate | null> {
    const row = await this.db
      .selectFrom("task_activity")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async findByIds(
    ids: readonly AggregateID[],
  ): Promise<TaskActivityAggregate[]> {
    const rows = await readList(ids, (asked) =>
      this.db
        .selectFrom("task_activity")
        .selectAll()
        .where("id", "in", asked)
        .execute(),
    );
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async save(
    activities: TaskActivityAggregate | readonly TaskActivityAggregate[],
  ): Promise<void> {
    const rows = (
      activities instanceof TaskActivityAggregate ? [activities] : activities
    ).map((activity) => this.#mapper.toPersistence(activity));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      for (let start = 0; start < rows.length; start += ROWS_AT_ONCE) {
        const written = rows.slice(start, start + ROWS_AT_ONCE);
        await trx
          .insertInto("task_activity")
          .values(written)
          .onConflict((conflict) =>
            conflict.column("id").doUpdateSet((update) => ({
              org_id: update.ref("excluded.org_id"),
              owner: update.ref("excluded.owner"),
              visibility: update.ref("excluded.visibility"),
              updated_at: update.ref("excluded.updated_at"),
              deleted_at: update.ref("excluded.deleted_at"),
              flow_name: update.ref("excluded.flow_name"),
              personal: update.ref("excluded.personal"),
              run_status: update.ref("excluded.run_status"),
              step_name: update.ref("excluded.step_name"),
              step_round: update.ref("excluded.step_round"),
              step_index: update.ref("excluded.step_index"),
              step_count: update.ref("excluded.step_count"),
              sessions: update.ref("excluded.sessions"),
              working: update.ref("excluded.working"),
              needs_input: update.ref("excluded.needs_input"),
              failed: update.ref("excluded.failed"),
            })),
          )
          .execute();
        await trx
          .insertInto("task_activity_outbox")
          .$call(enqueued(written.map(({ id }) => id)))
          .execute();
      }
    });
  }

  public async delete(activity: TaskActivityAggregate): Promise<boolean> {
    if (activity.deletedAt === null) {
      throw new ArgumentInvalidException(
        `the activity of task ${activity.id} must be deleted before its repository deletes it`,
      );
    }
    const written = {
      deleted_at: activity.deletedAt,
      updated_at: activity.updatedAt,
    };
    const result = await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("task_activity_outbox")
        .$call(enqueued([activity.id], { alive: true }))
        .execute();
      return trx
        .updateTable("task_activity")
        .set(written)
        .where("id", "=", activity.id)
        .where("deleted_at", "is", null)
        .executeTakeFirst();
    });
    return result.numUpdatedRows > 0n;
  }

  public async forgetTasks(taskIds: readonly string[]): Promise<void> {
    if (taskIds.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("task_activity_outbox")
        .where("task_id", "in", taskIds)
        .execute();
      await trx
        .deleteFrom("task_activity")
        .where("id", "in", taskIds)
        .execute();
    });
  }

  public async forgetOrganisation(orgId: string): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("task_activity_outbox")
        .where("org_id", "=", orgId)
        .execute();
      await trx
        .deleteFrom("task_activity")
        .where("org_id", "=", orgId)
        .execute();
    });
  }
}
