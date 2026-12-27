import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { LabelSetAggregate } from "@repo/core/modules/label/domain/label-set/label-set.aggregate";

export const LABEL_SET_REPOSITORY = Symbol("LABEL_SET_REPOSITORY");

export interface LabelSetRepositoryPort extends RepositoryPort<LabelSetAggregate> {
  findByIds(taskIds: readonly AggregateID[]): Promise<LabelSetAggregate[]>;
  findByOrganisation(orgId: string): Promise<LabelSetAggregate[]>;
  saveReceived(sets: readonly LabelSetAggregate[]): Promise<void>;
  deleteOfTasks(
    orgId: string,
    taskIds: readonly AggregateID[],
  ): Promise<boolean>;
  leaveOrganisation(
    orgId: string,
    kept: readonly LabelSetAggregate[],
  ): Promise<void>;
}
