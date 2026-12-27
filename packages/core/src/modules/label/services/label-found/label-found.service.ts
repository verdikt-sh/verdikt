import { Inject, Injectable } from "@nestjs/common";
import {
  LABEL_DB,
  type LabelDb,
} from "@repo/core/modules/label/database/label.tables";
import type { LabelNamesAggregate } from "@repo/core/modules/label/domain/label-names/label-names.aggregate";
import type {
  FoundLabel,
  LabelSource,
} from "@repo/core/modules/label/domain/label-set/label-set.types";
import type { Label } from "@repo/sdk/label";

export interface KeepFoundInput extends LabelSource {
  taskId: string;
  label: Label;
  at: Date;
}

export interface ForgetFoundInput {
  taskId: string;
  keys: readonly string[];
}

@Injectable()
export class LabelFoundService {
  public constructor(@Inject(LABEL_DB) private readonly db: LabelDb) {}

  public async keep({
    taskId,
    label,
    name,
    runId,
    at,
  }: KeepFoundInput): Promise<void> {
    const found = {
      value: label.value,
      found_by: name,
      run_id: runId,
      found_at: at,
    };
    await this.db
      .insertInto("task_label_found")
      .values({ task_id: taskId, key: label.key, ...found })
      .onConflict((conflict) =>
        conflict.columns(["task_id", "key"]).doUpdateSet(found),
      )
      .execute();
  }

  public async forget(
    { taskId, keys }: ForgetFoundInput,
    names: LabelNamesAggregate,
  ): Promise<void> {
    const rows = await this.db
      .selectFrom("task_label_found")
      .select(["key", "value"])
      .where("task_id", "=", taskId)
      .execute();
    const forgotten = rows.filter(
      (row) => keys.includes(row.key) || keys.includes(names.shownFor(row).key),
    );
    if (forgotten.length > 0) {
      await this.db
        .deleteFrom("task_label_found")
        .where("task_id", "=", taskId)
        .where(
          "key",
          "in",
          forgotten.map(({ key }) => key),
        )
        .execute();
    }
  }

  public async all(): Promise<ReadonlyMap<string, FoundLabel[]>> {
    const rows = await this.db
      .selectFrom("task_label_found")
      .select(["task_id", "key", "value", "found_by"])
      .orderBy("key")
      .execute();
    return new Map(
      [...Map.groupBy(rows, ({ task_id: taskId }) => taskId)].map(
        ([taskId, found]) => [
          taskId,
          found.map(({ key, value, found_by: by }) => ({ key, value, by })),
        ],
      ),
    );
  }
}
