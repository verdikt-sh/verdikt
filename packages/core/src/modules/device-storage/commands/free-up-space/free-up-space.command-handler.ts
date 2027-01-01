import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { FreeUpSpaceCommand } from "@repo/core/modules/device-storage/commands/free-up-space/free-up-space.command";
import type { FreeUpSpaceResponseDto } from "@repo/core/modules/device-storage/commands/free-up-space/free-up-space.response.dto";
import { StorageRemovalService } from "@repo/core/modules/device-storage/services/storage-removal/storage-removal.service";

@CommandHandler(FreeUpSpaceCommand)
@Injectable()
export class FreeUpSpaceCommandHandler implements ICommandHandler<FreeUpSpaceCommand> {
  public constructor(private readonly removals: StorageRemovalService) {}

  public execute({
    props,
  }: FreeUpSpaceCommand): Promise<FreeUpSpaceResponseDto> {
    return this.removals.freeUp(props.groups);
  }
}
