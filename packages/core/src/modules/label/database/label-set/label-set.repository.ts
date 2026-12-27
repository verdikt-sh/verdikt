import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { LabelSetRepositoryPort } from "@repo/core/modules/label/database/label-set/label-set.repository.port";
import {
  LABEL_DB,
  type LabelDb,
  type LabelTables,
} from "@repo/core/modules/label/database/label.tables";
import { LabelSetAggregate } from "@repo/core/modules/label/domain/label-set/label-set.aggregate";
import { LabelsSavedEvent } from "@repo/core/modules/label/domain/label-set/labels-saved.event";
import { LabelSetMapper } from "@repo/core/modules/label/mappers/label-set.mapper";
import type { TaskLabelTable } from "@repo/db/sqlite/tables/task-label.table";
import type { InsertQueryBuilder, InsertResult, Selectable } from "kysely";

const ROWS_AT_ONCE = 500;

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

function queuedAt(revision: number, labels: LabelSetAggregate) {
  return (
    insert: InsertQueryBuilder<LabelTables, "task_label_outbox", InsertResult>,
  ) =>
    insert
      .values(
        labels.changedKeys.map((key) => ({
          org_id: labels.orgId,
          task_id: labels.taskId,
          key,
          member_id: labels.changedBy,
          revision,
          changed_at: labels.updatedAt,
        })),
      )
      .onConflict((conflict) =>
        conflict
          .columns(["org_id", "task_id", "key"])
          .doUpdateSet((update) => ({
            member_id: update.ref("excluded.member_id"),
            revision: update.ref("excluded.revision"),
            changed_at: update.ref("excluded.changed_at"),
          })),
      );
}

@Injectable()
export class LabelSetRepository implements LabelSetRepositoryPort {
  readonly #mapper = new LabelSetMapper();

  public constructor(
    @Inject(LABEL_DB) private readonly db: LabelDb,
    private readonly events: EventBus,
  ) {}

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
    for (const orgId of await this.store(saved, { queues: true })) {
      this.events.publish(new LabelsSavedEvent(orgId));
    }
  }

  public async saveReceived(sets: readonly LabelSetAggregate[]): Promise<void> {
    await this.store(sets, { queues: false });
  }

  public async delete(labels: LabelSetAggregate): Promise<boolean> {
    const result = await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("task_label_outbox")
        .where("task_id", "=", labels.taskId)
        .execute();
      return trx
        .deleteFrom("task_label")
        .where("task_id", "=", labels.taskId)
        .executeTakeFirst();
    });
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
        await trx
          .deleteFrom("task_label_outbox")
          .where("org_id", "=", orgId)
          .where("task_id", "in", batch)
          .execute();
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
      for (const table of [
        "task_label",
        "task_label_outbox",
        "label_outbox_target",
      ] as const) {
        await trx.deleteFrom(table).where("org_id", "=", orgId).execute();
      }
    });
  }

  private async store(
    saved: readonly LabelSetAggregate[],
    { queues }: { queues: boolean },
  ): Promise<ReadonlySet<string>> {
    const changed = saved.filter(({ changedKeys }) => changedKeys.length > 0);
    const rows = this.rowsOf(changed);
    const queued = new Set<string>();
    if (changed.length === 0) {
      return queued;
    }
    await this.db.transaction().execute(async (trx) => {
      for (const { taskId, removedKeys } of changed) {
        if (removedKeys.length > 0) {
          await trx
            .deleteFrom("task_label")
            .where("task_id", "=", taskId)
            .where("key", "in", removedKeys)
            .execute();
        }
      }
      for (const batch of batches(rows)) {
        await trx.insertInto("task_label").$call(written(batch)).execute();
      }
      if (!queues) {
        return;
      }
      const targets = await trx
        .selectFrom("label_outbox_target")
        .select("org_id")
        .execute();
      for (const labels of changed) {
        const { taskId, orgId } = labels;
        await trx
          .deleteFrom("task_label_outbox")
          .where("task_id", "=", taskId)
          .where("org_id", "!=", orgId)
          .execute();
        if (!targets.some((target) => target.org_id === orgId)) {
          continue;
        }
        const last = await trx
          .selectFrom("task_label_outbox")
          .select((eb) => eb.fn.max("revision").as("revision"))
          .where("org_id", "=", orgId)
          .where("task_id", "=", taskId)
          .executeTakeFirst();
        await trx
          .insertInto("task_label_outbox")
          .$call(queuedAt((last?.revision ?? 0) + 1, labels))
          .execute();
        queued.add(orgId);
      }
    });
    return queued;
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
