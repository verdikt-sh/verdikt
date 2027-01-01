import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ChangeStorageChoicesCommand } from "@repo/core/modules/device-storage/commands/change-storage-choices/change-storage-choices.command";
import { StorageRemovalService } from "@repo/core/modules/device-storage/services/storage-removal/storage-removal.service";

@CommandHandler(ChangeStorageChoicesCommand)
@Injectable()
export class ChangeStorageChoicesCommandHandler implements ICommandHandler<ChangeStorageChoicesCommand> {
  public constructor(private readonly removals: StorageRemovalService) {}

  public async execute({ props }: ChangeStorageChoicesCommand): Promise<void> {
    await this.removals.change(props.change);
  }
}
