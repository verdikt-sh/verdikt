import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { LabelSetAggregate } from "@repo/core/modules/label/domain/label-set/label-set.aggregate";
import type { TaskLabelTable } from "@repo/db/sqlite/tables/task-label.table";
import { LABEL_ORIGINS, type LabelOrigin } from "@repo/sdk/label";
import type { Selectable } from "kysely";

export interface StoredLabelSet {
  taskId: string;
  orgId: string;
  labels: readonly Selectable<TaskLabelTable>[];
}

function originOf(stored: string): LabelOrigin {
  return LABEL_ORIGINS.find((origin) => origin === stored) ?? "hand";
}

export class LabelSetMapper implements PersistenceMapper<
  LabelSetAggregate,
  StoredLabelSet
> {
  public toDomain({
    taskId,
    orgId,
    labels,
  }: StoredLabelSet): LabelSetAggregate {
    const times = labels.map(({ set_at: at }) => at.getTime());
    return new LabelSetAggregate({
      id: taskId,
      props: {
        orgId,
        labels: labels.map((label) => ({
          key: label.key,
          value: label.value,
          origin: originOf(label.origin_kind),
          originName: label.origin_name,
          runId: label.run_id,
          setBy: label.set_by,
          setAt: label.set_at,
        })),
        changedKeys: [],
        changedBy: "",
      },
      createdAt: new Date(Math.min(...times)),
      updatedAt: new Date(Math.max(...times)),
    });
  }

  public toPersistence(labels: LabelSetAggregate): StoredLabelSet {
    const { taskId, orgId } = labels;
    return {
      taskId,
      orgId,
      labels: labels.labels.map((label) => ({
        task_id: taskId,
        key: label.key,
        org_id: orgId,
        value: label.value,
        origin_kind: label.origin,
        origin_name: label.originName,
        run_id: label.runId,
        set_by: label.setBy,
        set_at: label.setAt,
      })),
    };
  }
}
