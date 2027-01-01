import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { MoveTaskToPersonalCommand } from "@repo/core/modules/sync/commands/move-task-to-personal/move-task-to-personal.command";
import { SyncReturnService } from "@repo/core/modules/sync/services/sync-return/sync-return.service";

@CommandHandler(MoveTaskToPersonalCommand)
@Injectable()
export class MoveTaskToPersonalCommandHandler implements ICommandHandler<MoveTaskToPersonalCommand> {
  public constructor(private readonly returns: SyncReturnService) {}

  public execute({ props }: MoveTaskToPersonalCommand): Promise<void> {
    const { taskId, leavesBehind } = props;
    return this.returns.moveToPersonal(taskId, { leavesBehind });
  }
}
