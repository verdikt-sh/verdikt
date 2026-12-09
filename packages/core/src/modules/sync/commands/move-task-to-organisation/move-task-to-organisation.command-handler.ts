import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { MoveTaskToOrganisationCommand } from "@repo/core/modules/sync/commands/move-task-to-organisation/move-task-to-organisation.command";
import { SyncMoveService } from "@repo/core/modules/sync/services/sync-move/sync-move.service";

@CommandHandler(MoveTaskToOrganisationCommand)
@Injectable()
export class MoveTaskToOrganisationCommandHandler implements ICommandHandler<MoveTaskToOrganisationCommand> {
  public constructor(private readonly moves: SyncMoveService) {}

  public execute({ props }: MoveTaskToOrganisationCommand): Promise<void> {
    return this.moves.move(props);
  }
}
