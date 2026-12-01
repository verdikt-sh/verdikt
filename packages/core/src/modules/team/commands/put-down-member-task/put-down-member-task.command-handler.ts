import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { TaskService } from "@repo/core/modules/task/task.service";
import { PutDownMemberTaskCommand } from "@repo/core/modules/team/commands/put-down-member-task/put-down-member-task.command";
import { NotPickedUpException } from "@repo/core/modules/team/domain/picked-up/pick-up.exceptions";

@CommandHandler(PutDownMemberTaskCommand)
@Injectable()
export class PutDownMemberTaskCommandHandler implements ICommandHandler<PutDownMemberTaskCommand> {
  public constructor(private readonly tasks: TaskService) {}

  public async execute({ props }: PutDownMemberTaskCommand): Promise<void> {
    if (!(await this.tasks.putDown(props.taskId))) {
      throw new NotPickedUpException("This task is not picked up", {
        metadata: { taskId: props.taskId },
      });
    }
  }
}
