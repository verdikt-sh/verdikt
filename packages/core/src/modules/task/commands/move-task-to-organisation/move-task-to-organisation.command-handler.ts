import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { MoveTaskToOrganisationCommand } from "@repo/core/modules/task/commands/move-task-to-organisation/move-task-to-organisation.command";
import { TaskService } from "@repo/core/modules/task/task.service";

@CommandHandler(MoveTaskToOrganisationCommand)
@Injectable()
export class MoveTaskToOrganisationCommandHandler implements ICommandHandler<MoveTaskToOrganisationCommand> {
  public constructor(private readonly tasks: TaskService) {}

  public execute({ props }: MoveTaskToOrganisationCommand): Promise<void> {
    return this.tasks.moveToOrganisation(props);
  }
}
