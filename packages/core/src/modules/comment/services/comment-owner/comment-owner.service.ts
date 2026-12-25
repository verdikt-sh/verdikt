import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import {
  COMMENT_THREAD_REPOSITORY,
  type CommentThreadRepositoryPort,
  type CommentWriter,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import { TaskService } from "@repo/core/modules/task/task.service";

const OWNERS = "owners";

@Injectable()
export class CommentOwnerService {
  private readonly turns = new KeyedQueue();

  public constructor(
    @Inject(COMMENT_THREAD_REPOSITORY)
    private readonly threads: CommentThreadRepositoryPort,
    private readonly tasks: TaskService,
  ) {}

  public write<Written>(work: () => Promise<Written>): Promise<Written> {
    return this.turns.run(OWNERS, work);
  }

  public followTasks(taskIds: readonly string[]): Promise<void> {
    return this.turns.run(OWNERS, async () => {
      const asked = new Set(taskIds);
      const owners = await this.tasks.owners();
      await this.threads.followTasks(
        owners.filter(({ taskId }) => asked.has(taskId)),
      );
    });
  }

  public leaveOrganisation(orgId: string, to: CommentWriter): Promise<void> {
    return this.turns.run(OWNERS, () =>
      this.threads.leaveOrganisation(orgId, to),
    );
  }
}
