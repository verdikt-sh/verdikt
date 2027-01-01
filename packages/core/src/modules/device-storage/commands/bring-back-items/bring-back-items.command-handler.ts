import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { BringBackItemsCommand } from "@repo/core/modules/device-storage/commands/bring-back-items/bring-back-items.command";
import type { BringBackItemsResponseDto } from "@repo/core/modules/device-storage/commands/bring-back-items/bring-back-items.response.dto";
import { StorageMovesService } from "@repo/core/modules/device-storage/services/storage-moves/storage-moves.service";

@CommandHandler(BringBackItemsCommand)
@Injectable()
export class BringBackItemsCommandHandler implements ICommandHandler<BringBackItemsCommand> {
  public constructor(private readonly moves: StorageMovesService) {}

  public execute({
    props,
  }: BringBackItemsCommand): Promise<BringBackItemsResponseDto> {
    return this.moves.bringBack(props.items);
  }
}
