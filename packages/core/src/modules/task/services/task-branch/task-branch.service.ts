import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  TASK_LIST,
  type TaskListPort,
} from "@repo/core/modules/task/services/task-list/task-list.port";
import { WorktreeBranchChangedEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-branch-changed.event";

@EventsHandler(WorktreeBranchChangedEvent)
@Injectable()
export class TaskBranchService implements IEventHandler<WorktreeBranchChangedEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(TASK_LIST) private readonly tasks: TaskListPort,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "task" });
  }

  public async handle({
    taskId,
    branch,
  }: WorktreeBranchChangedEvent): Promise<void> {
    try {
      await this.tasks.keepBranch(taskId, branch);
    } catch (error) {
      this.logger.error(
        "the task of a worktree on another branch could not keep it",
        { taskId, err: error },
      );
    }
  }
}
