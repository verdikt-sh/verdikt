import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { LabelSetRepositoryPort } from "@repo/core/modules/label/database/label-set/label-set.repository.port";
import {
  LABEL_DB,
  type LabelDb,
} from "@repo/core/modules/label/database/label.tables";
import { LabelSetAggregate } from "@repo/core/modules/label/domain/label-set/label-set.aggregate";
import { LabelSetMapper } from "@repo/core/modules/label/mappers/label-set.mapper";
import type { TaskLabelTable } from "@repo/db/sqlite/tables/task-label.table";
import type {
  InsertQueryBuilder,
  InsertResult,
  Kysely,
  Selectable,
} from "kysely";

const ROWS_AT_ONCE = 500;

type LabelTables = LabelDb extends Kysely<infer Tables> ? Tables : never;

type LabelRow = Selectable<TaskLabelTable>;

function batches<Item>(items: readonly Item[]): Item[][] {
  return Array.from(
    { length: Math.ceil(items.length / ROWS_AT_ONCE) },
    (_, index) => items.slice(index * ROWS_AT_ONCE, (index + 1) * ROWS_AT_ONCE),
  );
}

function written(rows: readonly LabelRow[]) {
  return (
    insert: InsertQueryBuilder<LabelTables, "task_label", InsertResult>,
  ) =>
    insert.values(rows).onConflict((conflict) =>
      conflict.columns(["task_id", "key"]).doUpdateSet((update) => ({
        org_id: update.ref("excluded.org_id"),
        value: update.ref("excluded.value"),
        origin_kind: update.ref("excluded.origin_kind"),
        origin_name: update.ref("excluded.origin_name"),
        run_id: update.ref("excluded.run_id"),
        set_by: update.ref("excluded.set_by"),
        set_at: update.ref("excluded.set_at"),
      })),
    );
}

@Injectable()
export class LabelSetRepository implements LabelSetRepositoryPort {
  readonly #mapper = new LabelSetMapper();

  public constructor(@Inject(LABEL_DB) private readonly db: LabelDb) {}

  public async findAll(): Promise<LabelSetAggregate[]> {
    return this.setsOf(
      await this.db
        .selectFrom("task_label")
        .selectAll()
        .orderBy("task_id")
        .orderBy("key")
        .execute(),
    );
  }

  public async getById(taskId: AggregateID): Promise<LabelSetAggregate | null> {
    const [labels] = await this.findByIds([taskId]);
    return labels ?? null;
  }

  public async findByIds(
    taskIds: readonly AggregateID[],
  ): Promise<LabelSetAggregate[]> {
    return this.setsOf(
      await readList(taskIds, (asked) =>
        this.db
          .selectFrom("task_label")
          .selectAll()
          .where("task_id", "in", asked)
          .orderBy("task_id")
          .orderBy("key")
          .execute(),
      ),
    );
  }

  public async findByOrganisation(orgId: string): Promise<LabelSetAggregate[]> {
    return this.setsOf(
      await this.db
        .selectFrom("task_label")
        .selectAll()
        .where("org_id", "=", orgId)
        .orderBy("task_id")
        .orderBy("key")
        .execute(),
    );
  }

  public async save(
    sets: LabelSetAggregate | readonly LabelSetAggregate[],
  ): Promise<void> {
    const saved = sets instanceof LabelSetAggregate ? [sets] : sets;
    const rows = this.rowsOf(saved);
    const removals = saved.filter(({ removedKeys }) => removedKeys.length > 0);
    if (rows.length === 0 && removals.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      for (const { taskId, removedKeys } of removals) {
        await trx
          .deleteFrom("task_label")
          .where("task_id", "=", taskId)
          .where("key", "in", removedKeys)
          .execute();
      }
      for (const batch of batches(rows)) {
        await trx.insertInto("task_label").$call(written(batch)).execute();
      }
    });
  }

  public async delete(labels: LabelSetAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("task_label")
          .where("task_id", "=", labels.taskId)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }

  public async deleteOfTasks(
    orgId: string,
    taskIds: readonly AggregateID[],
  ): Promise<boolean> {
    let deleted = 0n;
    await this.db.transaction().execute(async (trx) => {
      for (const batch of batches(taskIds)) {
        const result = await trx
          .deleteFrom("task_label")
          .where("org_id", "=", orgId)
          .where("task_id", "in", batch)
          .executeTakeFirst();
        deleted += result.numDeletedRows;
      }
    });
    return deleted > 0n;
  }

  public async leaveOrganisation(
    orgId: string,
    kept: readonly LabelSetAggregate[],
  ): Promise<void> {
    const rows = this.rowsOf(kept);
    await this.db.transaction().execute(async (trx) => {
      for (const batch of batches(rows)) {
        await trx.insertInto("task_label").$call(written(batch)).execute();
      }
      await trx.deleteFrom("task_label").where("org_id", "=", orgId).execute();
    });
  }

  private rowsOf(sets: readonly LabelSetAggregate[]): LabelRow[] {
    return sets.flatMap((labels) => [
      ...this.#mapper.toPersistence(labels).labels,
    ]);
  }

  private setsOf(rows: readonly LabelRow[]): LabelSetAggregate[] {
    return [...Map.groupBy(rows, ({ task_id: taskId }) => taskId)].map(
      ([taskId, labels]) =>
        this.#mapper.toDomain({
          taskId,
          orgId: labels[0]?.org_id ?? "",
          labels,
        }),
    );
  }
}
