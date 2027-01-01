import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { PickedUpTaskAggregate } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.aggregate";
import type { TaskState } from "@repo/core/modules/task/domain/task/task.types";

export const PICKED_UP_TASK_REPOSITORY = Symbol("PICKED_UP_TASK_REPOSITORY");

export interface PickedUpTasksTurn {
  state: TaskState;
  at: Date;
}

export interface PickedUpTaskRepositoryPort extends RepositoryPort<PickedUpTaskAggregate> {
  findByIds(ids: readonly AggregateID[]): Promise<PickedUpTaskAggregate[]>;
  turnTogether(
    ids: readonly AggregateID[],
    turn: PickedUpTasksTurn,
  ): Promise<PickedUpTaskAggregate[]>;
}
