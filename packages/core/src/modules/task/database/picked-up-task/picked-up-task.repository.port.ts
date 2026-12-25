import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { PickedUpTaskAggregate } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.aggregate";

export const PICKED_UP_TASK_REPOSITORY = Symbol("PICKED_UP_TASK_REPOSITORY");

export interface PickedUpTaskRepositoryPort extends RepositoryPort<PickedUpTaskAggregate> {
  turnOff(ids: readonly AggregateID[]): Promise<PickedUpTaskAggregate[]>;
}
