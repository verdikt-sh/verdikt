import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type {
  TaskAggregate,
  TaskOwnership,
} from "@repo/core/modules/task/domain/task/task.aggregate";
import type { TaskState } from "@repo/core/modules/task/domain/task/task.types";

export const TASK_REPOSITORY = Symbol("TASK_REPOSITORY");

export interface TaskRepositoryPort extends RepositoryPort<TaskAggregate> {
  findArchived(): Promise<TaskAggregate[]>;
  findByIds(ids: readonly AggregateID[]): Promise<TaskAggregate[]>;
  findByIdsWithDeleted(ids: readonly AggregateID[]): Promise<TaskAggregate[]>;
  findTurnedOn(): Promise<TaskAggregate[]>;
  turnTogether(
    ids: readonly AggregateID[],
    turn: TaskTurnTogether,
  ): Promise<TaskAggregate[]>;
  applyRemote(tasks: readonly TaskAggregate[]): Promise<void>;
  moveToOrganisation(task: TaskAggregate): Promise<void>;
  returnToPersonal(input: TaskReturn & { at: Date }): Promise<void>;
}

export interface TaskTurnTogether {
  state: TaskState;
  at: Date;
}

export interface TaskReturn {
  orgId: string;
  taskIds: readonly string[] | null;
  to: TaskOwnership;
}
