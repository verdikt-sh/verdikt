import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RemoveStoredItemsCommand } from "@repo/core/modules/device-storage/commands/remove-stored-items/remove-stored-items.command";
import type { RemoveStoredItemsResponseDto } from "@repo/core/modules/device-storage/commands/remove-stored-items/remove-stored-items.response.dto";
import { StorageRemovalService } from "@repo/core/modules/device-storage/services/storage-removal/storage-removal.service";

@CommandHandler(RemoveStoredItemsCommand)
@Injectable()
export class RemoveStoredItemsCommandHandler implements ICommandHandler<RemoveStoredItemsCommand> {
  public constructor(private readonly removals: StorageRemovalService) {}

  public execute({
    props,
  }: RemoveStoredItemsCommand): Promise<RemoveStoredItemsResponseDto> {
    return this.removals.remove(props.items);
  }
}
