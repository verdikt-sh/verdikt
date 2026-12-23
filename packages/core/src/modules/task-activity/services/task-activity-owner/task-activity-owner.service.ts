import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import {
  TASK_ACTIVITY_REPOSITORY,
  type TaskActivityRepositoryPort,
} from "@repo/core/modules/task-activity/database/task-activity/task-activity.repository.port";

const OWNERS = "owners";

@Injectable()
export class TaskActivityOwnerService {
  private readonly turns = new KeyedQueue();

  public constructor(
    @Inject(TASK_ACTIVITY_REPOSITORY)
    private readonly activities: TaskActivityRepositoryPort,
  ) {}

  public write<Written>(work: () => Promise<Written>): Promise<Written> {
    return this.turns.run(OWNERS, work);
  }

  public leaveOrganisation(orgId: string): Promise<void> {
    return this.turns.run(OWNERS, () =>
      this.activities.forgetOrganisation(orgId),
    );
  }

  public forgetTasks(taskIds: readonly string[]): Promise<void> {
    return this.turns.run(OWNERS, () => this.activities.forgetTasks(taskIds));
  }
}
