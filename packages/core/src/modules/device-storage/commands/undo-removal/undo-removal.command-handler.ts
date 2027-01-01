import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { UndoRemovalCommand } from "@repo/core/modules/device-storage/commands/undo-removal/undo-removal.command";
import { StorageRemovalService } from "@repo/core/modules/device-storage/services/storage-removal/storage-removal.service";

@CommandHandler(UndoRemovalCommand)
@Injectable()
export class UndoRemovalCommandHandler implements ICommandHandler<UndoRemovalCommand> {
  public constructor(private readonly removals: StorageRemovalService) {}

  public async execute({ props }: UndoRemovalCommand): Promise<void> {
    await this.removals.undo(props.removalId);
  }
}
