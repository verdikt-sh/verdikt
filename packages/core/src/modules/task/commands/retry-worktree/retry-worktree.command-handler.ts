import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RetryWorktreeCommand } from "@repo/core/modules/task/commands/retry-worktree/retry-worktree.command";
import { TaskCreationService } from "@repo/core/modules/task/services/task-creation/task-creation.service";

@CommandHandler(RetryWorktreeCommand)
@Injectable()
export class RetryWorktreeCommandHandler implements ICommandHandler<RetryWorktreeCommand> {
  public constructor(private readonly creation: TaskCreationService) {}

  public execute({ props }: RetryWorktreeCommand): Promise<void> {
    return this.creation.retryWorktree(props.taskId);
  }
}
