import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { TaskActivityAggregate } from "@repo/core/modules/task-activity/domain/task-activity/task-activity.aggregate";

export const TASK_ACTIVITY_REPOSITORY = Symbol("TASK_ACTIVITY_REPOSITORY");

export interface TaskActivityRepositoryPort extends RepositoryPort<TaskActivityAggregate> {
  findByIds(ids: readonly AggregateID[]): Promise<TaskActivityAggregate[]>;
  forgetOrganisation(orgId: string): Promise<void>;
  forgetTasks(taskIds: readonly string[]): Promise<void>;
}
