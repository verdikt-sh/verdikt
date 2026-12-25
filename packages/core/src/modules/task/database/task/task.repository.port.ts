import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type {
  TaskAggregate,
  TaskOwnership,
} from "@repo/core/modules/task/domain/task/task.aggregate";

export const TASK_REPOSITORY = Symbol("TASK_REPOSITORY");

export interface TaskRepositoryPort extends RepositoryPort<TaskAggregate> {
  findArchived(): Promise<TaskAggregate[]>;
  findByIds(ids: readonly AggregateID[]): Promise<TaskAggregate[]>;
  findTurnedOn(): Promise<TaskAggregate[]>;
  turnOff(ids: readonly AggregateID[], at: Date): Promise<TaskAggregate[]>;
  applyRemote(tasks: readonly TaskAggregate[]): Promise<void>;
  moveToOrganisation(task: TaskAggregate): Promise<void>;
  returnToPersonal(input: TaskReturn): Promise<void>;
}

export interface TaskReturn {
  orgId: string;
  taskIds: readonly string[] | null;
  to: TaskOwnership;
}
